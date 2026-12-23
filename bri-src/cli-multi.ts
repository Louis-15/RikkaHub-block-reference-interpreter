/**
 * CLI 多图谱上下文、参数校验、根目录解析与独立缓存路径管理。
 *
 * 与 VS Code 版的区别：RikkaHub 运行的是无状态一次性 Node CLI，
 * 没有常驻进程、监听器和重建队列，只复用纯逻辑模块 `multiGraph.ts`。
 * 文件路由与跨库提示见 `cli-router.ts`。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { GraphIndex } from './src/core/graphIndex';
import { cleanRawPath } from './src/core/graphFileRouter';
import {
	buildGraphDisplayNameMap,
	isPathWithinRoot,
	normalizeGraphKey,
} from './src/core/multiGraph';
import {
	assertCachePathWritable,
	canonicalRootKey,
	defaultCacheDir,
	hashGraphKey,
	NOTE_DIR_NAMES,
	ownGet,
	readIndex,
	refreshIndex,
	resolveCanonicalPath,
	walkMarkdown,
	writeIndex,
	type IndexFile,
} from './index-store';

export const DEFAULT_TTL_MS = 30_000;

export interface CliArgs {
	cmd: string;
	positional: string[];
	opts: Record<string, string | boolean>;
	/** 重复 `--root` 收集到的原始目录列表（不按逗号拆分，兼容含逗号目录名） */
	roots: string[];
	/** `--roots` 收集到的列表（按逗号/分号/换行拆分） */
	rootsList: string[];
	/** 命令行是否显式传入了 `--root` 或 `--roots` */
	explicitRootFlag: boolean;
}

export interface SkippedRoot {
	root: string;
	reason: string;
}

export interface ResolvedRoots {
	roots: string[];
	skippedRoots: SkippedRoot[];
	warnings: string[];
}

export interface GraphContext {
	/** 用户传入的原始可读根目录（经 path.resolve） */
	root: string;
	/** 经 realpath 后的真实根目录路径（用于别名路径归属比对） */
	canonicalPath: string;
	/** 经 realpath + normalizeGraphKey 归一化的唯一键 */
	canonicalKey: string;
	/** 展示名称（同名文件夹自动附带父目录消歧） */
	displayName: string;
	/** 独立缓存文件路径 */
	cachePath: string;
	/** 当前索引数据 */
	index: IndexFile;
	/** 索引状态说明 */
	note: string;
	/** 嵌套图谱防护：需要从回退扫描中跳过的子图谱目录 */
	excludeRoots: string[];
}

// ─────────────────────────── 基础参数工具 ───────────────────────────

export const str = (v: string | boolean | undefined): string | undefined =>
	typeof v === 'string' ? v : undefined;

export function num(v: string | boolean | undefined): number | undefined {
	const s = str(v);
	if (s === undefined) return undefined;
	const trimmed = s.trim();
	if (trimmed.length === 0) return undefined;
	const n = Number(trimmed);
	return Number.isFinite(n) ? n : undefined;
}

/** 将 `--limit` 夹紧到 `[1, maxValue]`，避免负值触发 JS `slice(0, -1)` 错乱。 */
export function parseLimit(
	v: string | boolean | undefined,
	defaultValue: number,
	maxValue = 200,
): number {
	const parsed = num(v);
	if (parsed === undefined) return defaultValue;
	return Math.max(1, Math.min(Math.trunc(parsed), maxValue));
}

/** 解析非负数参数（如 `--depth`、`--ttl`），负数或非数字直接报错。 */
export function parseNonNegativeNumber(
	v: string | boolean | undefined,
	flagName: string,
	defaultValue: number,
): number {
	const s = str(v);
	if (s === undefined) return defaultValue;
	const n = num(v);
	if (n === undefined || n < 0) {
		throw new Error(`参数 ${flagName} 必须是非负数，收到：${s}`);
	}
	return n;
}

/** 解析正整数参数（如 `--max`），小于 1 直接报错。 */
export function parsePositiveInt(
	v: string | boolean | undefined,
	flagName: string,
	defaultValue: number,
): number {
	const s = str(v);
	if (s === undefined) return defaultValue;
	const n = num(v);
	if (n === undefined || n < 1) {
		throw new Error(`参数 ${flagName} 必须是 >= 1 的数字，收到：${s}`);
	}
	return Math.trunc(n);
}

/** 剥离外层引号、半角 `((...))` 或全角 `（（...））`，并转小写。 */
export function normalizeUuidInput(raw: string): string {
	let s = raw.trim();
	while (
		(s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
		(s.startsWith("'") && s.endsWith("'") && s.length >= 2)
	) {
		s = s.slice(1, -1).trim();
	}
	return s
		.replace(/^\(\((.*)\)\)$/s, '$1')
		.replace(/^（（(.*)））$/s, '$1')
		.trim()
		.toLowerCase();
}

/** 对 UUID 列表按出现顺序去重。 */
export function dedupeUuids(rawList: readonly string[]): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const raw of rawList) {
		const u = normalizeUuidInput(raw);
		if (!u || seen.has(u)) continue;
		seen.add(u);
		out.push(u);
	}
	return out;
}

/** 按 `,`、`;` 或换行分隔根目录列表（不用 `:`，避免与 Windows 盘符冲突）。 */
export function splitRootList(raw: string): string[] {
	return raw
		.split(/[,;\r\n]+/)
		.map((item) => cleanRawPath(item))
		.filter((item) => item.length > 0);
}

function isExistingDirectory(target: string): 'dir' | 'not-dir' | 'missing' {
	try {
		return fs.statSync(target).isDirectory() ? 'dir' : 'not-dir';
	} catch {
		return 'missing';
	}
}

/** 若某有效根目录名恰好是 `pages`/`journals` 且父目录含 `logseq/` 或兄弟正文目录，给出温和提醒。 */
function checkSubdirMistake(root: string): string | undefined {
	const base = path.basename(root).toLowerCase();
	if (!NOTE_DIR_NAMES.includes(base)) return undefined;
	const parent = path.dirname(root);
	if (parent === root) return undefined;
	const hasLogseq = isExistingDirectory(path.join(parent, 'logseq')) === 'dir';
	const siblingName = base === 'pages' ? 'journals' : 'pages';
	let hasSibling = false;
	try {
		hasSibling = fs
			.readdirSync(parent, { withFileTypes: true })
			.some((e) => e.isDirectory() && e.name.toLowerCase() === siblingName);
	} catch {
		hasSibling = false;
	}
	if (hasLogseq || hasSibling) {
		return `提示：根目录「${root}」疑似指向正文子目录；通常应传父目录「${parent}」以同时索引 pages/ 与 journals/。`;
	}
	return undefined;
}

// ─────────────────────────── 根目录与缓存 ───────────────────────────

/**
 * 合并、过滤、校验并按 realpath 去重图谱根目录。
 *
 * 优先级：命令行显式 `--root`/`--roots` > 环境变量 `BRI_ROOTS`/`BRI_ROOT` > `[cwd]`。
 */
export function resolveCliGraphRoots(
	args: Pick<CliArgs, 'roots' | 'rootsList' | 'explicitRootFlag'>,
	env: NodeJS.ProcessEnv = process.env,
	cwd: string = process.cwd(),
): ResolvedRoots {
	let rawCandidates: string[] = [];

	if (args.explicitRootFlag) {
		for (const item of args.rootsList) rawCandidates.push(...splitRootList(item));
		for (const item of args.roots) {
			const cleaned = cleanRawPath(item);
			if (cleaned.length > 0) rawCandidates.push(cleaned);
		}
		if (rawCandidates.length === 0) {
			throw new Error('显式传入的 --root / --roots 为空，请提供有效的笔记库根目录。');
		}
	} else {
		const envList = env.BRI_ROOTS ? splitRootList(env.BRI_ROOTS) : [];
		const envSingle = env.BRI_ROOT ? cleanRawPath(env.BRI_ROOT) : '';
		const combined = [...envList];
		if (envSingle.length > 0) combined.push(envSingle);
		rawCandidates = combined.length > 0 ? combined : [cwd];
	}

	const roots: string[] = [];
	const seenKeys = new Set<string>();
	const skippedRoots: SkippedRoot[] = [];
	const warnings: string[] = [];

	for (const candidate of rawCandidates) {
		const resolved = path.resolve(candidate);
		const kind = isExistingDirectory(resolved);
		if (kind === 'missing') {
			skippedRoots.push({ root: resolved, reason: '目录不存在' });
			continue;
		}
		if (kind === 'not-dir') {
			skippedRoots.push({ root: resolved, reason: '路径不是目录（请勿把单个文件传给 --root）' });
			continue;
		}
		const key = canonicalRootKey(resolved);
		if (seenKeys.has(key)) continue;
		seenKeys.add(key);
		roots.push(resolved);
		const warn = checkSubdirMistake(resolved);
		if (warn) warnings.push(warn);
	}

	if (roots.length === 0) {
		const detail = skippedRoots.map((s) => `  - ${s.root}（${s.reason}）`).join('\n');
		throw new Error(`没有可用的图谱根目录：\n${detail}`);
	}

	return { roots, skippedRoots, warnings };
}

/**
 * 计算某个图谱的独立缓存文件路径：
 * - 单图谱 + 显式 `--cache`：直接返回 `<file>`（100% 兼容旧脚本）；
 * - 多图谱 + 显式 `--cache`：派生 `<dir>/<name>-<hash><ext || '.json'>`；
 * - 未传 `--cache`（含单图谱）：统一放在 `~/.cache/bri/graphs/<hash>.json`。
 */
export function resolveCachePathForRoot(
	root: string,
	allRootsCount: number,
	explicitCache?: string,
): string {
	const hash = hashGraphKey(canonicalRootKey(root));
	if (explicitCache && explicitCache.trim().length > 0) {
		const resolvedExplicit = path.resolve(explicitCache);
		assertCachePathWritable(resolvedExplicit);
		if (allRootsCount <= 1) return resolvedExplicit;
		const parsed = path.parse(resolvedExplicit);
		return path.join(parsed.dir, `${parsed.name}-${hash}${parsed.ext || '.json'}`);
	}
	return path.join(defaultCacheDir(), 'graphs', `${hash}.json`);
}

function buildLoadNote(result: ReturnType<typeof refreshIndex>): string {
	return result.rebuilt
		? `索引已重建：${result.checked} 个文件，${result.elapsedMs}ms`
		: result.changed > 0
			? `索引已更新：${result.changed} 个文件变更，${result.elapsedMs}ms`
			: result.checked === 0
				? '索引命中缓存'
				: `索引已校验：${result.checked} 个文件无变更，${result.elapsedMs}ms`;
}

/** 刷新单个图谱的索引并按需写回缓存。 */
export function refreshGraphContext(
	ctx: GraphContext,
	opts: Record<string, string | boolean>,
): GraphContext {
	const prev = readIndex(ctx.cachePath);
	const ttlSeconds = parseNonNegativeNumber(opts.ttl, '--ttl', DEFAULT_TTL_MS / 1000);
	const result = refreshIndex(ctx.root, prev, {
		ttlMs: ttlSeconds * 1000,
		force: !!opts.fresh || !!opts.rebuild,
		excludeRoots: ctx.excludeRoots,
	});
	if (!prev || result.checked > 0 || result.changed > 0 || result.rebuilt) {
		writeIndex(ctx.cachePath, result.index);
	}
	ctx.index = result.index;
	ctx.note = buildLoadNote(result);
	return ctx;
}

/** 加载全部有效图谱的索引上下文。 */
export function loadGraphContexts(
	roots: readonly string[],
	opts: Record<string, string | boolean>,
	explicitCache?: string,
): GraphContext[] {
	const canonicalEntries = roots.map((root) => {
		const canonicalPath = resolveCanonicalPath(root);
		return { root, canonicalPath, canonicalKey: normalizeGraphKey(canonicalPath) };
	});
	const nameMap = buildGraphDisplayNameMap(roots);
	const ttlSeconds = parseNonNegativeNumber(opts.ttl, '--ttl', DEFAULT_TTL_MS / 1000);
	const force = !!opts.fresh || !!opts.rebuild;

	return canonicalEntries.map((entry) => {
		const cachePath = resolveCachePathForRoot(entry.root, roots.length, explicitCache);
		const excludeRoots = canonicalEntries
			.filter(
				(other) =>
					other.canonicalKey !== entry.canonicalKey &&
					isPathWithinRoot(other.canonicalPath, entry.canonicalPath),
			)
			.map((other) => other.canonicalPath);

		const prev = readIndex(cachePath);
		const result = refreshIndex(entry.root, prev, {
			ttlMs: ttlSeconds * 1000,
			force,
			excludeRoots,
		});
		if (!prev || result.checked > 0 || result.changed > 0 || result.rebuilt) {
			writeIndex(cachePath, result.index);
		}
		return {
			root: entry.root,
			canonicalPath: entry.canonicalPath,
			canonicalKey: entry.canonicalKey,
			displayName: nameMap.get(normalizeGraphKey(entry.root)) ?? path.basename(entry.root),
			cachePath,
			index: result.index,
			note: buildLoadNote(result),
			excludeRoots,
		};
	});
}

// ─────────────────────────── 图谱内容加载 ───────────────────────────

/** 只加载需要的文件：目标文件 + 引用链上的文件（按 maxDepth 截断）。 */
export function loadPartial(
	root: string,
	index: IndexFile,
	startRels: string[],
	maxDepth: number,
): GraphIndex {
	const graph = new GraphIndex({ tabSize: 4 });
	const loaded = new Set<string>();
	let frontier = [...new Set(startRels)].filter((r) => r.length > 0);

	for (let depth = 0; depth <= maxDepth && frontier.length > 0; depth++) {
		const next: string[] = [];
		for (const rel of frontier) {
			if (loaded.has(rel)) continue;
			loaded.add(rel);
			let content: string;
			try {
				content = fs.readFileSync(path.join(root, rel), 'utf8');
			} catch {
				continue;
			}
			graph.updateFile(rel, content);
			if (depth === maxDepth) continue;
			const parsed = graph.getParsedFile(rel);
			if (!parsed) continue;
			for (const hit of parsed.references) {
				for (const target of ownGet(index.ids, hit.uuid) ?? []) {
					if (!loaded.has(target)) next.push(target);
				}
			}
		}
		frontier = next;
	}
	return graph;
}

/** 全量加载。只在 blockFind 全库搜索和 blockCheck 时用。 */
export async function loadFull(
	root: string,
	excludeRoots?: readonly string[],
): Promise<GraphIndex> {
	const entries = walkMarkdown(root, { excludeRoots });
	const graph = new GraphIndex({ tabSize: 4 });
	const contents = new Map<string, string>();
	for (const e of entries) {
		try {
			contents.set(e.rel, fs.readFileSync(e.abs, 'utf8'));
		} catch {
			/* 跳过读失败的文件 */
		}
	}
	await graph.rebuild(
		entries.map((e) => e.rel),
		(rel) => Promise.resolve(contents.get(rel) ?? ''),
	);
	return graph;
}
