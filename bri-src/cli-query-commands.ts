/**
 * CLI 索引、检索、反链、审计与生成 ID 命令：
 * `index`、`stats`、`blockBacklinks`、`blockFind`、`blockCheck`、`blockNewId`。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { searchBlocks, type BlockSearchCandidate } from './src/core/blockSearch';
import { auditReferences } from './src/core/refAudit';
import { formatBlockRef, formatIdPropertyLine, generateBlockUuid } from './src/core/blockIdentity';
import { parseMarkdown } from './src/core/blockParser';
import { buildBlockPath } from './src/core/blockPath';
import {
	buildNoteOutline,
	outlineWasCollapsed,
	renderOutline,
} from './src/core/noteOutline';
import { indexSizeKB, ownGet, ownHas } from './index-store';
import {
	loadFull,
	loadPartial,
	normalizeUuidInput,
	num,
	parseLimit,
	str,
	type CliArgs,
	type GraphContext,
	type SkippedRoot,
} from './cli-multi';
import {
	findUuidInOtherGraphs,
	resolveCliFile,
	resolveScopedContexts,
} from './cli-router';

/** 执行 `index`（强制重建索引）。 */
export function cmdIndex(contexts: GraphContext[], skippedRoots: readonly SkippedRoot[]): void {
	if (contexts.length === 1) {
		const ctx = contexts[0]!;
		const payload: Record<string, unknown> = {
			note: ctx.note,
			root: ctx.root,
			cache: ctx.cachePath,
			files: Object.keys(ctx.index.files).length,
			ids: Object.keys(ctx.index.ids).length,
			refs: Object.keys(ctx.index.refs).length,
			indexKB: indexSizeKB(ctx.index),
			builtAt: new Date(ctx.index.builtAt).toISOString(),
		};
		if (skippedRoots.length > 0) payload.skippedRoots = skippedRoots;
		console.log(JSON.stringify(payload, null, 2));
		return;
	}

	const graphs = contexts.map((ctx) => ({
		displayName: ctx.displayName,
		root: ctx.root,
		cache: ctx.cachePath,
		note: ctx.note,
		files: Object.keys(ctx.index.files).length,
		ids: Object.keys(ctx.index.ids).length,
		refs: Object.keys(ctx.index.refs).length,
		indexKB: indexSizeKB(ctx.index),
		builtAt: new Date(ctx.index.builtAt).toISOString(),
	}));
	const payload: Record<string, unknown> = {
		graphsCount: graphs.length,
		totalFiles: graphs.reduce((sum, g) => sum + g.files, 0),
		totalIds: graphs.reduce((sum, g) => sum + g.ids, 0),
		totalRefs: graphs.reduce((sum, g) => sum + g.refs, 0),
		totalIndexKB: graphs.reduce((sum, g) => sum + g.indexKB, 0),
		graphs,
	};
	if (skippedRoots.length > 0) payload.skippedRoots = skippedRoots;
	console.log(JSON.stringify(payload, null, 2));
}

/** 执行 `stats`（索引与笔记库统计）。 */
export function cmdStats(contexts: GraphContext[], skippedRoots: readonly SkippedRoot[]): void {
	const statOf = (ctx: GraphContext) => ({
		displayName: ctx.displayName,
		note: ctx.note,
		root: ctx.root,
		cache: ctx.cachePath,
		files: Object.keys(ctx.index.files).length,
		blocksWithId: Object.keys(ctx.index.ids).length,
		referencedTargets: Object.keys(ctx.index.refs).length,
		referenceCount: Object.values(ctx.index.refs).reduce((n, list) => n + list.length, 0),
		duplicateIds: Object.values(ctx.index.ids).filter((list) => list.length > 1).length,
		// 使用 ownHas 而非 `in`，避免极端情况下撞上原型链属性名（如 constructor / toString）。
		danglingRefs: Object.keys(ctx.index.refs).filter((u) => !ownHas(ctx.index.ids, u)).length,
		indexKB: indexSizeKB(ctx.index),
		builtAt: new Date(ctx.index.builtAt).toISOString(),
	});

	if (contexts.length === 1) {
		const s = statOf(contexts[0]!);
		const payload: Record<string, unknown> = {
			note: s.note,
			root: s.root,
			cache: s.cache,
			files: s.files,
			blocksWithId: s.blocksWithId,
			referencedTargets: s.referencedTargets,
			referenceCount: s.referenceCount,
			duplicateIds: s.duplicateIds,
			danglingRefs: s.danglingRefs,
			indexKB: s.indexKB,
			builtAt: s.builtAt,
		};
		if (skippedRoots.length > 0) payload.skippedRoots = skippedRoots;
		console.log(JSON.stringify(payload, null, 2));
		return;
	}

	const graphs = contexts.map(statOf);
	const payload: Record<string, unknown> = {
		graphsCount: graphs.length,
		totalFiles: graphs.reduce((sum, g) => sum + g.files, 0),
		totalBlocksWithId: graphs.reduce((sum, g) => sum + g.blocksWithId, 0),
		totalReferenceCount: graphs.reduce((sum, g) => sum + g.referenceCount, 0),
		totalDuplicateIds: graphs.reduce((sum, g) => sum + g.duplicateIds, 0),
		totalDanglingRefs: graphs.reduce((sum, g) => sum + g.danglingRefs, 0),
		totalIndexKB: graphs.reduce((sum, g) => sum + g.indexKB, 0),
		graphs,
	};
	if (skippedRoots.length > 0) payload.skippedRoots = skippedRoots;
	console.log(JSON.stringify(payload, null, 2));
}

/** 渲染单个图谱内的反链明细（按文件分组，并附带 `›` 祖先章节路径）。 */
function formatBacklinkEntries(
	root: string,
	refs: Array<[string, number]>,
	headingPrefix: '##' | '###',
): string[] {
	const byFile = new Map<string, number[]>();
	for (const [rel, line] of refs) {
		const list = byFile.get(rel) ?? [];
		list.push(line);
		byFile.set(rel, list);
	}

	const out: string[] = [];
	for (const [rel, lines] of byFile) {
		out.push(`${headingPrefix} ${rel}（${lines.length} 处）`);
		let fileLines: string[] = [];
		let parsed: ReturnType<typeof parseMarkdown> | undefined;
		try {
			const content = fs.readFileSync(path.join(root, rel), 'utf8');
			parsed = parseMarkdown(rel, content, { tabSize: 4 });
			fileLines = parsed.lines;
		} catch {
			/* 文件读不到就只报行号 */
		}
		for (const line of lines.sort((a, b) => a - b)) {
			// 与 VS Code / Antigravity `backlinkReport` 对齐：直接输出最近 3 级 `›` 祖先路径，
			// 避免 AI 为补全章节上下文而额外多跑 N 次 `blockFind --outline`。
			let pathSuffix = '';
			if (parsed) {
				// 必须取包含该行的「最内层」块（跨度最小；同跨度取更靠后的子块），
				// 否则 `findIndex` 会命中 `parent === -1` 的最外层父章节导致面包屑为空。
				let blockIdx = -1;
				let bestSpan = Number.POSITIVE_INFINITY;
				for (let i = 0; i < parsed.blocks.length; i++) {
					const b = parsed.blocks[i]!;
					if (line >= b.startLine && line <= b.endLine) {
						const span = b.endLine - b.startLine;
						if (span <= bestSpan) {
							bestSpan = span;
							blockIdx = i;
						}
					}
				}
				if (blockIdx >= 0) {
					const ancestor = buildBlockPath(parsed, blockIdx, { maxDepth: 3 });
					if (ancestor) pathSuffix = `（${ancestor}）`;
				}
			}
			const text = (fileLines[line] ?? '').trim().slice(0, 160);
			out.push(`- 第 ${line + 1} 行${pathSuffix}${text ? `：${text}` : ''}`);
		}
		out.push('');
	}
	return out;
}

/** 执行 `blockBacklinks`。 */
export function cmdBlockBacklinks(args: CliArgs, contexts: GraphContext[]): void {
	const { positional, opts } = args;
	const uuid = normalizeUuidInput(positional[0] ?? '');
	if (!uuid) {
		throw new Error('缺少块 UUID：例如 blockBacklinks 66c73a56-ddda-44d2-80dd-009e44406fd4');
	}
	const scoped = resolveScopedContexts(contexts, str(opts.graph));

	if (opts.verbose) {
		for (const ctx of scoped) console.error(`[${ctx.displayName}] ${ctx.note}`);
	}

	// 单图谱保持原有输出格式。
	if (contexts.length === 1 || scoped.length === 1) {
		const ctx = scoped[0]!;
		const refs = ownGet(ctx.index.refs, uuid) ?? [];
		if (refs.length === 0) {
			console.log(`没有找到引用 ${uuid} 的地方。`);
			return;
		}
		const out = [`${uuid} 被 ${refs.length} 处引用：`, '', ...formatBacklinkEntries(ctx.root, refs, '##')];
		console.log(out.join('\n'));
		return;
	}

	// 多图谱：输出有定义或有引用的图谱，方便一眼揪出跨库错引。
	const active = scoped
		.map((ctx) => ({
			ctx,
			defs: ownGet(ctx.index.ids, uuid) ?? [],
			refs: ownGet(ctx.index.refs, uuid) ?? [],
		}))
		.filter((item) => item.defs.length > 0 || item.refs.length > 0);

	if (active.length === 0) {
		console.log(`在已加载的 ${scoped.length} 个图谱中都没有找到 ${uuid} 的定义或引用。`);
		return;
	}

	const totalRefs = active.reduce((sum, item) => sum + item.refs.length, 0);
	const out: string[] = [`${uuid} 在 ${active.length} 个图谱中有关联（共 ${totalRefs} 处引用）：`, ''];
	for (const { ctx, defs, refs } of active) {
		const defStatus =
			defs.length > 0 ? `有定义（${defs.join(', ')}）` : '无定义（疑似跨库或悬空引用）';
		out.push(`## [${ctx.displayName}] — ${defStatus}，${refs.length} 处引用`);
		if (refs.length > 0) {
			out.push(...formatBacklinkEntries(ctx.root, refs, '###'));
		} else {
			out.push('');
		}
	}
	console.log(out.join('\n'));
}

/** 执行 `blockFind`（目录 / 标题清单 / 单文件搜索 / 全库联合搜索）。 */
export async function cmdBlockFind(args: CliArgs, contexts: GraphContext[]): Promise<void> {
	const { positional, opts } = args;
	const graphSelector = str(opts.graph);
	const query = str(opts.query) ?? positional[0] ?? '';
	const limit = parseLimit(opts.limit, 20, 200);
	const headingsOnly = !!opts.headings;
	const headingLevel = num(opts.level);
	const fileOpt = str(opts.file);
	const isMulti = contexts.length > 1;

	// 目录模式：必须指定 --file，与查询词无关。
	if (opts.outline) {
		if (!fileOpt) {
			throw new Error('目录模式需要 --file：例如 --file "pages/示例笔记.md" --outline');
		}
		const resolved = resolveCliFile(contexts, fileOpt, graphSelector, opts);
		const { ctx, rel, absPath, displayPath } = resolved;
		const outlineContent = fs.readFileSync(absPath, 'utf8');
		const outlineParsed = parseMarkdown(rel, outlineContent, { tabSize: 4 });

		// 目录默认 200 条：标题多的笔记按搜块的 20 条截断会失去意义。
		const outlineDepth = num(opts['outline-depth']);
		const outlineOptions = {
			limit: parseLimit(opts.limit, 200, 500),
			maxLevel:
				outlineDepth !== undefined && outlineDepth >= 1
					? Math.min(Math.trunc(outlineDepth), 6)
					: undefined,
		};

		const entries = buildNoteOutline(outlineParsed, outlineOptions);
		const collapsed = outlineWasCollapsed(outlineParsed, outlineOptions);

		if (entries.length === 0) {
			console.log('该笔记没有标题，也没有可列的块。');
			return;
		}

		const head = [
			`${displayPath}：${entries.length} 条，${outlineParsed.lines.length} 行，共 ${outlineParsed.references.length} 处块引用。`,
			'格式：`起始行–结束行  # 层级 标题  引用数`。把行范围交给 blockRef --file --start/--end 即可精读那一节。',
		];
		if (collapsed) {
			head.push(
				'该笔记标题较多，只列到前几级。要看更深的层级，加 --outline-depth 3（或 4）；若按具体小节名找深层正文，也可顺手调一次 blockFind --file ... --query "小节名"。',
			);
		}
		if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);
		console.log(head.join('\n') + '\n\n' + renderOutline(entries));
		return;
	}

	if (fileOpt) {
		const resolved = resolveCliFile(contexts, fileOpt, graphSelector, opts);
		const { ctx, rel } = resolved;
		if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);
		const graph = loadPartial(ctx.root, ctx.index, [rel], 0);
		const hits = searchBlocks(graph, {
			query,
			filePath: rel,
			headingsOnly,
			headingLevel,
			limit,
		});
		if (hits.length === 0) {
			console.log('没有匹配的块。');
			return;
		}
		hits.forEach((h, i) => {
			const id = h.uuid ? `id: ${h.uuid}` : h.invalidId ? `非法 id: ${h.invalidId}` : 'no id';
			const where = h.pathText ? `  ‹ ${h.pathText}` : '';
			const prefix = isMulti ? `[${ctx.displayName}] ` : '';
			console.log(`${i + 1}. ${prefix}${h.path}:${h.startLine + 1}  ${h.title}  [${id}]${where}`);
		});
		return;
	}

	if (query.trim().length === 0) {
		throw new Error('全库搜索需要 --query；只列某篇笔记的大纲请加 --file');
	}

	const scoped = resolveScopedContexts(contexts, graphSelector);
	if (opts.verbose) {
		for (const ctx of scoped) console.error(`[${ctx.displayName}] ${ctx.note}`);
	}

	// 合并全部目标图谱候选后按 score 降序 → 图谱名 → 路径 → 行号全局排序再 slice(0, limit)。
	const merged: Array<{ graphName: string; hit: BlockSearchCandidate }> = [];
	for (const ctx of scoped) {
		const graph = await loadFull(ctx.root, ctx.excludeRoots);
		const hits = searchBlocks(graph, { query, headingsOnly, headingLevel, limit });
		for (const hit of hits) {
			merged.push({ graphName: ctx.displayName, hit });
		}
	}

	if (merged.length === 0) {
		console.log('没有匹配的块。');
		return;
	}

	merged.sort(
		(a, b) =>
			b.hit.score - a.hit.score ||
			a.graphName.localeCompare(b.graphName) ||
			a.hit.path.localeCompare(b.hit.path) ||
			a.hit.startLine - b.hit.startLine,
	);

	merged.slice(0, limit).forEach(({ graphName, hit: h }, i) => {
		const id = h.uuid ? `id: ${h.uuid}` : h.invalidId ? `非法 id: ${h.invalidId}` : 'no id';
		const where = h.pathText ? `  ‹ ${h.pathText}` : '';
		const prefix = isMulti ? `[${graphName}] ` : '';
		console.log(`${i + 1}. ${prefix}${h.path}:${h.startLine + 1}  ${h.title}  [${id}]${where}`);
	});
}

/** 执行 `blockCheck`（单图谱审计 + 悬空引用跨库提示）。 */
export async function cmdBlockCheck(args: CliArgs, contexts: GraphContext[]): Promise<void> {
	const { positional, opts } = args;
	const resolved = resolveCliFile(contexts, positional[0] ?? '', str(opts.graph), opts);
	const { ctx, rel } = resolved;

	const graph = await loadFull(ctx.root, ctx.excludeRoots);
	const parsed = graph.getParsedFile(rel);
	if (!parsed) throw new Error(`未找到文件: ${rel}`);

	const audit = auditReferences(parsed, graph, {});
	if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);

	const payload: Record<string, unknown> = { file: rel, ...audit };
	if (contexts.length > 1) {
		payload.graphName = ctx.displayName;
		payload.graphRoot = ctx.root;
		const excludeOwner = new Set([ctx.canonicalKey]);
		const crossGraphHints: Array<{
			uuid: string;
			/** 1-based 行号（与 errors[i].line 的 0-based 区分开） */
			lineNumber: number;
			foundInGraphs: string[];
		}> = [];
		for (const issue of audit.errors) {
			if (issue.code !== 'dangling-reference' || !issue.uuid || issue.line === undefined) continue;
			const foundInGraphs = findUuidInOtherGraphs(contexts, excludeOwner, issue.uuid);
			if (foundInGraphs.length > 0) {
				crossGraphHints.push({
					uuid: issue.uuid,
					lineNumber: issue.line + 1,
					foundInGraphs,
				});
			}
		}
		if (crossGraphHints.length > 0) {
			payload.crossGraphHints = crossGraphHints;
		}
	}
	console.log(JSON.stringify(payload, null, 2));
}

/** 执行 `blockNewId`（跨全部已加载图谱 + 同批互查重）。 */
export function cmdBlockNewId(args: CliArgs, contexts: GraphContext[]): void {
	const count = parseLimit(args.opts.count, 1, 20);
	const generated = new Set<string>();
	const isTaken = (u: string): boolean => {
		if (generated.has(u)) return true;
		return contexts.some((ctx) => !!ownGet(ctx.index.ids, u));
	};

	const out: string[] = [];
	for (let i = 0; i < count; i++) {
		const uuid = generateBlockUuid({ isTaken });
		generated.add(uuid);
		out.push(
			[
				`uuid: ${uuid}`,
				`id 行: ${formatIdPropertyLine(uuid, '  ')}`,
				`行内引用: ${formatBlockRef(uuid)}`,
				`嵌入引用: ${formatBlockRef(uuid, 'embed')}`,
			].join('\n'),
		);
	}
	console.log(out.join('\n\n'));
}
