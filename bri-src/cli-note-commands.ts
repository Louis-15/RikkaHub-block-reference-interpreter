/**
 * CLI 跨笔记检索命令：`tagList` 与 `noteFind`。
 *
 * 关键架构设计：
 * 1. **轻量启动路径**：`tagList` / `noteFind` 完全不依赖 `index.json`，
 *    通过 `createNoteGraphTargets` 直接构建目标元信息（0 次磁盘 stat、0 次冷重建），
 *    避免 `loadGraphContexts` + 全量快照导致的冷缓存双倍解析，且传 `--graph A` 时对他库 0 I/O；
 * 2. **绝对路径快照契约**：`loadFullForNoteSnapshot` 独立以 `target.canonicalPath` 为基准
 *    构造绝对路径 key 传入 `GraphIndex`，绝不改动既有 `loadFull()`（后者传相对路径）；
 * 3. **Android 路径与缩写兼容**：绝对路径选择器先 `cleanRawPath` 剥引号再经
 *    `resolveCanonicalPath` 对齐 `/sdcard` ↔ `/storage/emulated/0` 并拦截未加载第三目录；
 *    `resolveCliNoteSelector` 兼容 `示例笔记.md` 缩写，并在 `routeScopedTarget` 命中后把
 *    规范化 `page.path` 透传给 `findNotes`，彻底防止内层二次失效；
 * 4. **多图谱隔离与完整重排**：`relatedTo + inMoc` 显式跨图谱直接拒绝，同名冲突列出 `--graph`
 *    候选；联合 `query`/`tags` 查询完整合并并重排 `hits` / `totalHitCount` /
 *    `fallbackPartialHits` / `conceptHints` / `suggestedTags`，并用 `truncateOutput` 兜底预算。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { GraphIndex } from './src/core/graphIndex';
import { cleanRawPath } from './src/core/graphFileRouter';
import { t } from './src/core/i18n';
import {
	buildGraphDisplayNameMap,
	isPathWithinRoot,
	normalizeGraphKey,
} from './src/core/multiGraph';
import {
	buildGraphLinkSnapshot,
	resolvePageSelector,
	type GraphLinkSnapshot,
	type SnapshotPage,
} from './src/core/noteLinks';
import {
	findNotes,
	listTags,
	type NoteFindHit,
	type NoteFindResult,
} from './src/core/noteSearch';
import { renderNoteFind, renderTagList } from './src/core/noteSearchRender';
import type { OutlineListTree } from './src/core/outlineListTree';
import { NOTE_DIR_NAMES, resolveCanonicalPath, walkMarkdown } from './index-store';
import { loadAssistantTrees } from './cli-assistant-files';
import { parseLimit, parsePositiveInt, str, type CliArgs } from './cli-multi';
import { resolveScopedContexts } from './cli-router';

const DEFAULT_MAX_CHARS = 20_000;

/** 供 `tagList` / `noteFind` 使用的轻量图谱目标（不读写 `index.json`）。 */
export interface NoteGraphTarget {
	root: string;
	canonicalPath: string;
	canonicalKey: string;
	displayName: string;
	excludeRoots: string[];
}

/** `cmdNoteFind` 接受的扩展参数（`cli.ts` 的 `ParsedCliArgs` 满足此结构）。 */
export interface NoteCliArgs extends CliArgs {
	tags?: string[];
}

interface LoadedNoteContext {
	target: NoteGraphTarget;
	snapshot: GraphLinkSnapshot;
	tagTree?: OutlineListTree;
	mocTree?: OutlineListTree;
}

type RouteResult =
	| {
			kind: 'single';
			context: LoadedNoteContext;
			resolvedRelatedTo?: string;
			resolvedInMoc?: string;
	  }
	| { kind: 'concept-multi'; contexts: LoadedNoteContext[] }
	| { error: string };

/**
 * 构建轻量图谱目标列表（0 次磁盘 stat、0 次读写 `index.json`）。
 * 仅计算规范化真实路径、展示名与嵌套图谱排除列表。
 */
export function createNoteGraphTargets(roots: readonly string[]): NoteGraphTarget[] {
	const canonicalEntries = roots.map((root) => {
		const canonicalPath = resolveCanonicalPath(root);
		return { root, canonicalPath, canonicalKey: normalizeGraphKey(canonicalPath) };
	});
	const nameMap = buildGraphDisplayNameMap(roots);

	return canonicalEntries.map((entry) => {
		const excludeRoots = canonicalEntries
			.filter(
				(other) =>
					other.canonicalKey !== entry.canonicalKey &&
					isPathWithinRoot(other.canonicalPath, entry.canonicalPath),
			)
			.map((other) => other.canonicalPath);
		return {
			root: entry.root,
			canonicalPath: entry.canonicalPath,
			canonicalKey: entry.canonicalKey,
			displayName: nameMap.get(normalizeGraphKey(entry.root)) ?? path.basename(entry.root),
			excludeRoots,
		};
	});
}

/**
 * 为跨笔记快照加载全量 `GraphIndex`（绝对路径 key 版）。
 *
 * 必须独立于 `cli-multi.ts` 的 `loadFull()`：后者传相对路径 `e.rel` 给 `GraphIndex`，
 * 而 `buildGraphLinkSnapshot(graphRoot, index)` 内部依赖 `path.relative(graphRoot, absPath)`，
 * 若混用相对路径会导致 `relKey` 基准错乱。
 */
async function loadFullForNoteSnapshot(
	target: NoteGraphTarget,
): Promise<{ graph: GraphIndex; fileCount: number; elapsedMs: number }> {
	const startMs = Date.now();
	const entries = walkMarkdown(target.canonicalPath, { excludeRoots: target.excludeRoots });
	const graph = new GraphIndex({ tabSize: 4 });
	const contents = new Map<string, string>();
	const absPaths: string[] = [];

	for (const entry of entries) {
		const abs = path.join(target.canonicalPath, entry.rel);
		absPaths.push(abs);
		try {
			contents.set(abs, fs.readFileSync(abs, 'utf8'));
		} catch {
			/* 跳过单文件读取失败，保持其余笔记可用 */
		}
	}

	await graph.rebuild(absPaths, (abs) => Promise.resolve(contents.get(abs) ?? ''));
	return { graph, fileCount: absPaths.length, elapsedMs: Date.now() - startMs };
}

/** 按需加载单个目标图谱的配置大纲树与链接快照。 */
async function loadNoteContext(
	target: NoteGraphTarget,
	verbose: boolean,
): Promise<LoadedNoteContext> {
	const { tagTree, mocTree } = loadAssistantTrees(target.canonicalPath);
	const { graph, fileCount, elapsedMs } = await loadFullForNoteSnapshot(target);
	if (verbose) {
		console.error(`[${target.displayName}] 已直读全库快照（${fileCount} 篇笔记，${elapsedMs}ms）`);
	}
	const snapshot = buildGraphLinkSnapshot(target.canonicalPath, graph);
	return { target, snapshot, tagTree, mocTree };
}

/** 渲染路径转回相对于图谱根的正斜杠路径；多图谱下附加 `[displayName] ` 前缀。 */
function formatSnapshotPath(target: NoteGraphTarget, absPath: string, isMulti: boolean): string {
	const rel = path.relative(target.canonicalPath, absPath).replace(/\\/g, '/');
	return isMulti ? `[${target.displayName}] ${rel}` : rel;
}

/** 总输出字符预算兜底截断（保留完整行边界）。 */
export function truncateOutput(text: string, maxChars: number): string {
	if (text.length <= maxChars) return text;
	const footer = `\n\n${t('(output exceeded the {0} character limit and was truncated)', maxChars)}`;
	const budget = Math.max(0, maxChars - footer.length);
	const lines = text.split('\n');
	const kept: string[] = [];
	let length = 0;
	for (const line of lines) {
		const nextLen = length + (kept.length > 0 ? 1 : 0) + line.length;
		if (nextLen > budget) break;
		kept.push(line);
		length = nextLen;
	}
	return `${kept.join('\n').trimEnd()}${footer}`;
}

/**
 * 归一化 `--tags` 入参：
 * - 支持重复 `--tags` 与半角逗号 `,`、全角逗号 `，`、分号 `;` 拆分；
 * - **严禁按中文顿号 `、` 拆分**（保护如 `喜剧、笑点`、`挑逗、撩拨` 等合法受控标签）；
 * - 显式传入了 `--tags` 但拆完为空数组时直接报错，防止静默退化为全库查询。
 */
export function splitTagsValues(rawTags: readonly string[]): string[] {
	if (rawTags.length === 0) return [];
	const seen = new Set<string>();
	const out: string[] = [];
	for (const chunk of rawTags) {
		for (const part of chunk.split(/[,，;]/)) {
			const trimmed = part.trim();
			if (!trimmed) continue;
			if (!seen.has(trimmed)) {
				seen.add(trimmed);
				out.push(trimmed);
			}
		}
	}
	if (out.length === 0) {
		throw new Error('参数 --tags 不能为空（多标签请用逗号分隔或重复传入 --tags；不会按顿号「、」拆分）。');
	}
	return out;
}

/**
 * 归一化 `--related-to` / `--in-moc` 选择器：
 * - 先经 `cleanRawPath` 剥除首尾引号；
 * - 仅当是绝对路径时调用 `resolveCanonicalPath`（对齐 Android `/sdcard` 与 `/storage/emulated/0`）；
 * - 绝对路径必须落在当前 `scoped` 图谱之一内，未加载第三目录或被 `--graph` 排除直接报错。
 */
function normalizeSelectorPath(
	raw: string | undefined,
	flagName: string,
	scoped: readonly NoteGraphTarget[],
	allTargets: readonly NoteGraphTarget[],
): string | undefined {
	if (raw === undefined) return undefined;
	const cleaned = cleanRawPath(raw);
	if (!cleaned) {
		throw new Error(`参数 ${flagName} 缺少值`);
	}
	if (!path.isAbsolute(cleaned)) {
		return cleaned;
	}
	const canonical = resolveCanonicalPath(cleaned);
	const insideScoped = scoped.some((target) => isPathWithinRoot(canonical, target.canonicalPath));
	if (!insideScoped) {
		const loadedList = allTargets.map((item) => `  - ${item.root}（${item.displayName}）`).join('\n');
		throw new Error(
			`参数 ${flagName} 的路径「${cleaned}」不在当前目标图谱范围内，请检查 --root 或 --graph。\n当前已加载的图谱：\n${loadedList}`,
		);
	}
	return canonical;
}

/**
 * CLI 侧页面选择器：先走核心 `resolvePageSelector`；若未命中且是不含路径分隔符的 `*.md`
 * 缩写（如 `傲娇.md`），再兼容 `pages/<name>`、`journals/<name>` 与去 `.md` 后缀。
 * 若同库命中多候选则显式报错，防止静默误选。
 */
function resolveCliNoteSelector(
	snapshot: GraphLinkSnapshot,
	selector: string,
): SnapshotPage | undefined {
	const direct = resolvePageSelector(snapshot, selector);
	if (direct) return direct;

	const trimmed = selector.trim().replace(/^["']+|["']+$/g, '');
	const lower = trimmed.toLowerCase();
	if (!lower.endsWith('.md') || trimmed.includes('/') || trimmed.includes('\\')) {
		return undefined;
	}

	const stem = trimmed.slice(0, -3);
	const candidates = new Map<string, SnapshotPage>();
	const tryAdd = (candidate: string): void => {
		const hit = resolvePageSelector(snapshot, candidate);
		if (hit) candidates.set(hit.pathKey, hit);
	};

	for (const dir of NOTE_DIR_NAMES) {
		tryAdd(`${dir}/${trimmed}`);
	}
	tryAdd(stem);

	if (candidates.size === 1) {
		return [...candidates.values()][0];
	}
	if (candidates.size > 1) {
		const detail = [...candidates.values()]
			.map((p) => `  - ${path.relative(snapshot.graphRoot, p.path).replace(/\\/g, '/')}`)
			.join('\n');
		throw new Error(`「${selector}」在当前图谱内匹配到多个文件，请改用完整相对路径：\n${detail}`);
	}
	return undefined;
}

/** 构造多图谱同名冲突错误（列出全部 `--graph` 候选路径）。 */
function formatAmbiguousError(selector: string, matches: readonly LoadedNoteContext[]): string {
	const list = matches.map((m) => `  - ${m.target.root}（${m.target.displayName}）`).join('\n');
	return t(
		'"{0}" matches notes in multiple graphs. Please pass `graphRoot` to disambiguate:\n{1}',
		selector,
		list,
	);
}

/**
 * 路由 `--related-to` 与 `--in-moc` 的所属图谱，并在命中实体页时透传规范化 `page.path`，
 * 防止内层 `findNotes` / `runMocSearch` 再次调用原版 `resolvePageSelector` 时因 `*.md` 缩写失效。
 */
function routeScopedTarget(
	contexts: readonly LoadedNoteContext[],
	relatedTo?: string,
	inMoc?: string,
): RouteResult {
	if (relatedTo) {
		const relMatches: Array<{ context: LoadedNoteContext; page: SnapshotPage }> = [];
		for (const item of contexts) {
			const page = resolveCliNoteSelector(item.snapshot, relatedTo);
			if (page) relMatches.push({ context: item, page });
		}
		if (relMatches.length > 1) {
			return {
				error: formatAmbiguousError(
					relatedTo,
					relMatches.map((m) => m.context),
				),
			};
		}
		if (relMatches.length === 1) {
			const { context: targetCtx, page: relPage } = relMatches[0]!;
			let resolvedInMoc: string | undefined;
			if (inMoc) {
				const mocInSame = resolveCliNoteSelector(targetCtx.snapshot, inMoc);
				if (mocInSame) {
					// 命中同一图谱目录页后透传绝对路径 `page.path`，确保内层 100% 命中。
					resolvedInMoc = mocInSame.path;
				} else {
					const mocInOther = contexts.filter(
						(item) =>
							item !== targetCtx && resolveCliNoteSelector(item.snapshot, inMoc) !== undefined,
					);
					if (mocInOther.length > 0) {
						return {
							error: t(
								'Refused cross-graph query: relatedTo "{0}" belongs to graph "{1}", while inMoc "{2}" is in another graph ({3}).',
								relatedTo,
								targetCtx.target.root,
								inMoc,
								mocInOther.map((c) => c.target.root).join(', '),
							),
						};
					}
					resolvedInMoc = inMoc;
				}
			}
			return {
				kind: 'single',
				context: targetCtx,
				resolvedRelatedTo: relPage.path,
				resolvedInMoc,
			};
		}

		// 无实体页命中：未传 `--in-moc` 时回退检查未建页概念桥梁。
		if (!inMoc) {
			const cKey = relatedTo.replace(/^\[\[|\]\]$/g, '').replace(/___/g, '/').toLowerCase();
			const conceptMatches = contexts.filter((item) => item.snapshot.ghostConceptInLinks.has(cKey));
			if (conceptMatches.length === 1) {
				return { kind: 'single', context: conceptMatches[0]!, resolvedRelatedTo: relatedTo };
			}
			if (conceptMatches.length > 1) {
				return { kind: 'concept-multi', contexts: conceptMatches };
			}
		}
		return {
			error: t('Note or concept bridge "{0}" was not found in any scoped graph.', relatedTo),
		};
	}

	// 仅传 `--in-moc`
	const mocMatches: Array<{ context: LoadedNoteContext; page: SnapshotPage }> = [];
	for (const item of contexts) {
		const page = resolveCliNoteSelector(item.snapshot, inMoc!);
		if (page) mocMatches.push({ context: item, page });
	}
	if (mocMatches.length > 1) {
		return {
			error: formatAmbiguousError(
				inMoc!,
				mocMatches.map((m) => m.context),
			),
		};
	}
	if (mocMatches.length === 1) {
		return {
			kind: 'single',
			context: mocMatches[0]!.context,
			resolvedInMoc: mocMatches[0]!.page.path,
		};
	}
	return { error: t('MOC page "{0}" was not found in any scoped graph.', inMoc!) };
}

/** 校验并解析 `noteFind` 的 `--tag-mode` 参数。 */
function parseTagMode(raw: string | undefined): 'all' | 'any' {
	if (raw === undefined) return 'all';
	const lowered = raw.trim().toLowerCase();
	if (lowered === 'all' || lowered === 'any') return lowered;
	throw new Error(`参数 --tag-mode 仅支持 all 或 any，收到：${raw}`);
}

/** 执行 `tagList` 命令（轻量直读，不读写 `index.json`）。 */
export async function cmdTagList(
	args: NoteCliArgs,
	targets: readonly NoteGraphTarget[],
): Promise<void> {
	if (args.positional.length > 0) {
		throw new Error(
			`tagList 不接受位置参数（收到「${args.positional.join(' ')}」）；按标签查笔记请改用 bri noteFind --tags "${args.positional[0]}"`,
		);
	}
	const scoped = resolveScopedContexts(targets, str(args.opts.graph));
	if (scoped.length === 0) {
		console.log(t('No Tine graph is currently indexed.'));
		return;
	}

	const includeIssues = args.opts.issues === true || args.opts['include-issues'] === true;
	const limit = parseLimit(args.opts.limit, 200, 200);
	const maxChars = parsePositiveInt(args.opts.max, '--max', DEFAULT_MAX_CHARS);
	const perGraphChars = Math.max(1000, Math.floor(maxChars / scoped.length));
	const isMulti = scoped.length > 1;
	const verbose = args.opts.verbose === true;

	const sections: string[] = [];
	for (const target of scoped) {
		const ctx = await loadNoteContext(target, verbose);
		const data = listTags(target.displayName, ctx.snapshot, ctx.tagTree, ctx.mocTree, includeIssues);
		sections.push(
			renderTagList(data, {
				limit,
				includeIssues,
				showHeader: isMulti,
				maxChars: perGraphChars,
			}),
		);
	}

	console.log(truncateOutput(sections.join('\n\n'), maxChars));
}

/** 执行 `noteFind` 命令（轻量直读，完整支持单/多图谱 7 种参数组合）。 */
export async function cmdNoteFind(
	args: NoteCliArgs,
	targets: readonly NoteGraphTarget[],
): Promise<void> {
	const { opts, positional } = args;
	const explicitQuery = str(opts.query);
	if (explicitQuery !== undefined && positional.length > 0) {
		throw new Error(
			`不能同时传 --query 与位置参数（收到位置参数「${positional.join(' ')}」）；请统一放进 --query。`,
		);
	}
	const rawQuery = explicitQuery !== undefined ? explicitQuery : positional.join(' ');
	const query = rawQuery.trim() || undefined;

	const rawTags = args.tags ?? (str(opts.tags) !== undefined ? [str(opts.tags)!] : []);
	const tags = splitTagsValues(rawTags);
	const tagMode = parseTagMode(str(opts['tag-mode']));
	const includeChildren = opts['include-children'] === true;

	// 校验 `--no-content` 与 `--include-content` 互斥冲突。
	const hasNoContent = opts['no-content'] === true;
	const explicitIncludeContent =
		typeof opts['include-content'] === 'boolean' ? opts['include-content'] : undefined;
	if (hasNoContent && explicitIncludeContent === true) {
		throw new Error('参数 --no-content 与 --include-content=true 冲突，请只保留一个。');
	}
	const includeContent = hasNoContent
		? false
		: explicitIncludeContent !== undefined
			? explicitIncludeContent
			: true;

	// 校验 `--moc-depth` 与兼容别名 `--max-moc-depth` 是否冲突。
	const depthA = str(opts['moc-depth']);
	const depthB = str(opts['max-moc-depth']);
	const mocDepthA = depthA !== undefined ? parseLimit(depthA, 3, 5) : undefined;
	const mocDepthB = depthB !== undefined ? parseLimit(depthB, 3, 5) : undefined;
	if (mocDepthA !== undefined && mocDepthB !== undefined && mocDepthA !== mocDepthB) {
		throw new Error(
			`参数 --moc-depth（${mocDepthA}）与 --max-moc-depth（${mocDepthB}）取值冲突，请只保留一个。`,
		);
	}
	const maxMocDepth = mocDepthA ?? mocDepthB ?? 3;

	const limit = parseLimit(opts.limit, 20, 50);
	const maxChars = parsePositiveInt(opts.max, '--max', DEFAULT_MAX_CHARS);

	// 预校验 `--related-to` / `--in-moc` 是否显式为空（在全空 usage 分支之前）。
	const hasRelatedFlag = str(opts['related-to']) !== undefined;
	const hasMocFlag = str(opts['in-moc']) !== undefined;
	if (hasRelatedFlag && !cleanRawPath(str(opts['related-to'])!)) {
		throw new Error('参数 --related-to 缺少值');
	}
	if (hasMocFlag && !cleanRawPath(str(opts['in-moc'])!)) {
		throw new Error('参数 --in-moc 缺少值');
	}

	// 全空保护：直接返回 CLI 版用法提示，绝不扫盘加载全库。
	if (!query && tags.length === 0 && !hasRelatedFlag && !hasMocFlag) {
		console.log(renderNoteFind({ mode: 'usage', hits: [] }));
		return;
	}

	const scoped = resolveScopedContexts(targets, str(opts.graph));
	if (scoped.length === 0) {
		console.log(t('No Tine graph is currently indexed.'));
		return;
	}

	const relatedTo = normalizeSelectorPath(str(opts['related-to']), '--related-to', scoped, targets);
	const inMoc = normalizeSelectorPath(str(opts['in-moc']), '--in-moc', scoped, targets);

	const verbose = opts.verbose === true;
	const contexts: LoadedNoteContext[] = [];
	for (const target of scoped) {
		contexts.push(await loadNoteContext(target, verbose));
	}

	// 刻意省略 `hideProperties`，让 core 自动使用 `core/hiddenProperties.ts` 的 30+ 项默认值。
	const baseQuery = {
		query,
		tags,
		tagMode,
		includeChildren,
		maxMocDepth,
		includeContent,
		limit,
	};
	const isMulti = scoped.length > 1;

	// 有 `--related-to` 或 `--in-moc` 时执行严格单图谱归属与冲突判定。
	if (relatedTo || inMoc) {
		const routed = routeScopedTarget(contexts, relatedTo, inMoc);
		if ('error' in routed) {
			throw new Error(routed.error);
		}
		if (routed.kind === 'concept-multi') {
			const perGraphChars = Math.max(1000, Math.floor(maxChars / routed.contexts.length));
			const parts: string[] = [];
			for (const item of routed.contexts) {
				const res = findNotes(
					item.snapshot,
					{ ...baseQuery, relatedTo },
					item.tagTree,
					item.mocTree,
				);
				parts.push(
					`## [${item.target.displayName}]\n${renderNoteFind(res, {
						maxChars: perGraphChars,
						formatPath: (p) => formatSnapshotPath(item.target, p, true),
					})}`,
				);
			}
			console.log(truncateOutput(parts.join('\n\n'), maxChars));
			return;
		}

		const item = routed.context;
		const result = findNotes(
			item.snapshot,
			{
				...baseQuery,
				relatedTo: routed.resolvedRelatedTo,
				inMoc: routed.resolvedInMoc,
			},
			item.tagTree,
			item.mocTree,
		);
		const rendered = renderNoteFind(result, {
			maxChars,
			formatPath: (p) => formatSnapshotPath(item.target, p, isMulti),
		});
		console.log(truncateOutput(rendered, maxChars));
		return;
	}

	// 单图谱：直接查询并渲染。
	if (contexts.length === 1) {
		const item = contexts[0]!;
		const result = findNotes(item.snapshot, baseQuery, item.tagTree, item.mocTree);
		const rendered = renderNoteFind(result, {
			maxChars,
			formatPath: (p) => formatSnapshotPath(item.target, p, false),
		});
		console.log(truncateOutput(rendered, maxChars));
		return;
	}

	// 多图谱联合搜索：单库以 limit: 50 执行，完整合并 5 项结果后重排并截取。
	const mergedHits: Array<{ hit: NoteFindHit; target: NoteGraphTarget }> = [];
	const mergedPartial: Array<{ hit: NoteFindHit; target: NoteGraphTarget }> = [];
	const conceptHints: NonNullable<NoteFindResult['conceptHints']> = [];
	const suggestedTags = new Set<string>();
	let totalHitCount = 0;

	for (const item of contexts) {
		const res = findNotes(item.snapshot, { ...baseQuery, limit: 50 }, item.tagTree, item.mocTree);
		totalHitCount += res.totalHitCount ?? res.hits.length;
		for (const hit of res.hits) {
			mergedHits.push({ hit, target: item.target });
		}
		for (const pHit of res.fallbackPartialHits ?? []) {
			mergedPartial.push({ hit: pHit, target: item.target });
		}
		conceptHints.push(...(res.conceptHints ?? []));
		for (const st of res.suggestedTags ?? []) {
			suggestedTags.add(st);
		}
	}

	mergedHits.sort(
		(a, b) => b.hit.score - a.hit.score || a.hit.pageName.localeCompare(b.hit.pageName, 'zh-CN'),
	);
	mergedPartial.sort(
		(a, b) => b.hit.score - a.hit.score || a.hit.pageName.localeCompare(b.hit.pageName, 'zh-CN'),
	);

	const pathOwner = new Map<string, NoteGraphTarget>();
	for (const entry of [...mergedHits, ...mergedPartial]) {
		if (entry.hit.path) {
			pathOwner.set(entry.hit.path, entry.target);
		}
	}

	const combined: NoteFindResult = {
		mode: 'search',
		totalHitCount,
		hits: mergedHits.slice(0, limit).map((x) => x.hit),
		fallbackPartialHits:
			mergedHits.length === 0 && mergedPartial.length > 0
				? mergedPartial.slice(0, 5).map((x) => x.hit)
				: undefined,
		conceptHints:
			conceptHints.length > 0
				? conceptHints.sort((a, b) => b.refCount - a.refCount).slice(0, 5)
				: undefined,
		suggestedTags: suggestedTags.size > 0 ? [...suggestedTags].slice(0, 6) : undefined,
		queryTerms: query ? query.split(/\s+/).filter(Boolean) : [],
		usedTags: tags,
	};

	const rendered = renderNoteFind(combined, {
		maxChars,
		formatPath: (p) => {
			const owner = pathOwner.get(p);
			return owner ? formatSnapshotPath(owner, p, true) : p;
		},
	});
	console.log(truncateOutput(rendered, maxChars));
}
