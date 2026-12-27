/**
 * CLI 图谱选择器、文件路径路由适配与跨图谱 UUID 提示。
 *
 * 从 `cli-multi.ts` 拆出以保持每个源码文件在 400 行以内。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { cleanRawPath, routeGraphFile } from './src/core/graphFileRouter';
import { isPathWithinRoot, normalizeGraphKey } from './src/core/multiGraph';
import {
	canonicalRootKey,
	NOTE_DIR_NAMES,
	ownGet,
	ownHas,
	resolveCanonicalPath,
} from './index-store';
import { refreshGraphContext, type GraphContext } from './cli-multi';

export interface ResolvedCliFile {
	ctx: GraphContext;
	/** 相对于图谱根的正斜杠路径 */
	rel: string;
	/** 磁盘上的绝对路径 */
	absPath: string;
	/** 单图谱为 `rel`，多图谱为 `[图谱名] rel` */
	displayPath: string;
}

function isRegularFile(target: string): boolean {
	try {
		return fs.statSync(target).isFile();
	} catch {
		return false;
	}
}

/** 按 `--graph` 参数筛选目标图谱，显式区分「名称歧义」与「未加载」。 */
export function resolveScopedContexts<
	T extends Pick<GraphContext, 'root' | 'canonicalPath' | 'canonicalKey' | 'displayName'>,
>(contexts: readonly T[], graphSelector?: string): T[] {
	if (!graphSelector || cleanRawPath(graphSelector).length === 0) {
		return [...contexts];
	}
	const cleaned = cleanRawPath(graphSelector);
	const selectorKey = canonicalRootKey(cleaned);
	const selectorNorm = normalizeGraphKey(cleaned);

	const exact = contexts.filter(
		(ctx) => ctx.canonicalKey === selectorKey || normalizeGraphKey(ctx.root) === selectorNorm,
	);
	if (exact.length === 1) return exact;

	const lower = cleaned.toLowerCase();
	const byName = contexts.filter(
		(ctx) =>
			ctx.displayName.toLowerCase() === lower ||
			path.basename(ctx.root).toLowerCase() === lower ||
			path.basename(ctx.canonicalPath).toLowerCase() === lower,
	);
	if (byName.length === 1) return byName;
	if (byName.length > 1) {
		const list = byName.map((c) => `  - ${c.root}（展示名：${c.displayName}）`).join('\n');
		throw new Error(
			`--graph "${cleaned}" 存在歧义，匹配到以下多个图谱，请改用完整路径或消歧名：\n${list}`,
		);
	}

	const loadedList = contexts.map((c) => `  - ${c.root}（${c.displayName}）`).join('\n');
	throw new Error(`--graph "${cleaned}" 未加载。当前已索引的图谱：\n${loadedList}`);
}

/** 获取某个图谱实际存在的正文目录名（大小写不敏感，去重）。 */
function actualNoteDirsOf(ctx: GraphContext): string[] {
	const dirs = new Set<string>();
	try {
		for (const e of fs.readdirSync(ctx.root, { withFileTypes: true })) {
			if (e.isDirectory() && !e.name.startsWith('.') && NOTE_DIR_NAMES.includes(e.name.toLowerCase())) {
				dirs.add(e.name);
			}
		}
	} catch {
		/* 读取失败时继续从索引文件首段推断 */
	}
	for (const rel of Object.keys(ctx.index.files)) {
		const slash = rel.indexOf('/');
		if (slash > 0) {
			const head = rel.slice(0, slash);
			if (NOTE_DIR_NAMES.includes(head.toLowerCase())) dirs.add(head);
		}
	}
	return dirs.size > 0 ? [...dirs] : [...NOTE_DIR_NAMES];
}

/**
 * 统一解析 CLI 的文件参数：
 * 1. `exists` 一律用 `isRegularFile`，防目录路径触发 EISDIR；
 * 2. 绝对路径先 `realpath` 再匹配图谱，拦截 `graphRoot === undefined`（未加载的第三目录）；
 * 3. 相对路径支持省略实际大小写的 `Pages/`/`Journals/` 前缀与 `endsWith` 文件名缩写，
 *    并同时拦截跨图谱与同图谱内的重名冲突；
 * 4. 唯一命中但不在 `index.files` 内时，仅强制刷新 1 次索引；仍不在索引则报错退出。
 */
export function resolveCliFile(
	allContexts: readonly GraphContext[],
	rawFilePath: string,
	graphSelector: string | undefined,
	opts: Record<string, string | boolean>,
): ResolvedCliFile {
	const cleaned = cleanRawPath(rawFilePath);
	if (!cleaned) throw new Error('缺少文件路径参数。');

	const scoped = resolveScopedContexts(allContexts, graphSelector);
	const isMulti = allContexts.length > 1;
	const canonicalRoots = scoped.map((c) => c.canonicalPath);
	const byCanonicalKey = new Map(scoped.map((c) => [c.canonicalKey, c]));

	const isAbs = path.isAbsolute(cleaned);
	const routeInput = isAbs ? resolveCanonicalPath(cleaned) : cleaned;

	const routed = routeGraphFile({
		rawFilePath: routeInput,
		requestedGraphRoot: graphSelector ? scoped[0]?.canonicalPath : undefined,
		roots: canonicalRoots,
		exists: isRegularFile,
	});

	let chosenCtx: GraphContext | undefined;
	let chosenAbs: string | undefined;

	if (routed.kind === 'ok') {
		if (!routed.graphRoot) {
			// 分支 2 放行了磁盘存在但不在任何已加载图谱根内的绝对路径，这里必须拦截。
			const loadedList = allContexts.map((c) => `  - ${c.root}`).join('\n');
			throw new Error(
				`文件「${cleaned}」不在任何已加载的图谱根目录内，请通过 --root 加载对应图谱。\n当前已索引的图谱：\n${loadedList}`,
			);
		}
		chosenCtx = byCanonicalKey.get(normalizeGraphKey(routed.graphRoot));
		chosenAbs = routed.absolutePath;
	} else if (routed.kind === 'ambiguous') {
		throw new Error(routed.message);
	} else if (!isAbs) {
		const normalizedRel = path.normalize(cleaned);
		if (normalizedRel.startsWith('..') || path.isAbsolute(normalizedRel)) {
			throw new Error(routed.message);
		}
		const posixRel = normalizedRel.replace(/\\/g, '/').replace(/^\.\//, '');

		const candidates = new Map<string, { ctx: GraphContext; absPath: string; rel: string }>();
		const addCandidate = (ctx: GraphContext, rel: string): void => {
			const candidateAbs = path.resolve(ctx.canonicalPath, rel);
			if (!isPathWithinRoot(candidateAbs, ctx.canonicalPath)) return;
			if (!isRegularFile(candidateAbs)) return;
			const finalRel = path.relative(ctx.canonicalPath, candidateAbs).replace(/\\/g, '/');
			const key = `${ctx.canonicalKey}\0${normalizeGraphKey(finalRel)}`;
			if (!candidates.has(key)) {
				candidates.set(key, { ctx, absPath: candidateAbs, rel: finalRel });
			}
		};

		for (const ctx of scoped) {
			// 1) 按图谱实际存在的正文目录名补前缀（兼容 Linux 下 Pages/、Journals/）
			for (const dir of actualNoteDirsOf(ctx)) {
				addCandidate(ctx, `${dir}/${posixRel}`);
			}
			// 2) 按索引已有文件做 endsWith 缩写匹配
			for (const indexedRel of Object.keys(ctx.index.files)) {
				if (indexedRel === posixRel || indexedRel.endsWith(`/${posixRel}`)) {
					addCandidate(ctx, indexedRel);
				}
			}
		}

		const list = [...candidates.values()];
		if (list.length === 1) {
			chosenCtx = list[0]!.ctx;
			chosenAbs = list[0]!.absPath;
		} else if (list.length > 1) {
			const detail = list
				.map((item) => `  - [${item.ctx.displayName}] ${item.rel} (${item.absPath})`)
				.join('\n');
			throw new Error(
				`路径「${cleaned}」命中了多个候选文件，请传入完整相对路径或用 --graph 消歧：\n${detail}`,
			);
		} else {
			throw new Error(routed.message);
		}
	} else {
		throw new Error(routed.message);
	}

	if (!chosenCtx || !chosenAbs) {
		throw new Error(routed.kind === 'not-found' ? routed.message : `未找到文件: ${cleaned}`);
	}

	const rel = path.relative(chosenCtx.canonicalPath, chosenAbs).replace(/\\/g, '/');
	if (!ownHas(chosenCtx.index.files, rel)) {
		// 刚新建尚未进入 30s 缓存的笔记：只强制刷新 1 次，避免死循环。
		refreshGraphContext(chosenCtx, { ...opts, fresh: true });
		if (!ownHas(chosenCtx.index.files, rel)) {
			throw new Error(
				`文件「${rel}」存在，但不在图谱 [${chosenCtx.displayName}] 的索引范围内（请确认它位于 pages/ 或 journals/ 下，且未被排除规则跳过）。`,
			);
		}
	}

	return {
		ctx: chosenCtx,
		rel,
		absPath: chosenAbs,
		displayPath: isMulti ? `[${chosenCtx.displayName}] ${rel}` : rel,
	};
}

/** 查询某个 UUID 是否存在于其他已加载图谱的索引中（仅查索引，不读盘、不跨库渲染）。 */
export function findUuidInOtherGraphs(
	allContexts: readonly GraphContext[],
	excludeKeys: ReadonlySet<string>,
	uuid: string,
): string[] {
	const found: string[] = [];
	for (const ctx of allContexts) {
		if (excludeKeys.has(ctx.canonicalKey)) continue;
		const hits = ownGet(ctx.index.ids, uuid);
		if (hits && hits.length > 0) found.push(ctx.displayName);
	}
	return found;
}

/** 汇总缺失 UUID 的跨图谱提示行（去重，绝不跨库渲染）。 */
export function formatCrossGraphHints(
	allContexts: readonly GraphContext[],
	ownerCtx: GraphContext,
	uuids: readonly string[],
): string[] {
	if (allContexts.length <= 1) return [];
	const exclude = new Set([ownerCtx.canonicalKey]);
	const seen = new Set<string>();
	const hints: string[] = [];
	for (const raw of uuids) {
		const uuid = raw.toLowerCase();
		if (seen.has(uuid)) continue;
		seen.add(uuid);
		const others = findUuidInOtherGraphs(allContexts, exclude, uuid);
		if (others.length > 0) {
			hints.push(
				`提示：UUID \`${uuid}\` 不在当前图谱 [${ownerCtx.displayName}]，但存在于其他已加载图谱（${others.join('、')}）。Tine / Logseq 不会跨图谱渲染引用。`,
			);
		}
	}
	return hints;
}
