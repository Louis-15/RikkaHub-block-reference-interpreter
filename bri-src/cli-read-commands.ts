/**
 * CLI 读内容命令：`blockRef`、`blockNote`。
 *
 * 严格遵守跨图谱隔离：
 * - 按行精读 `blockRef --file` 和整篇展开/摘要 `blockNote` 仅在文件所属图谱内解析引用；
 * - 缺失 UUID 若存在于其他已加载图谱，仅附加文字提示，绝不跨库渲染；
 * - 多图谱下按 UUID 读块时共享 `--max` 总预算，耗尽后立即停止且绝不输出空标题。
 */

import * as fs from 'node:fs';

import { resolveBlock, resolveBlocks } from './src/core/resolve';
import { buildExpandedNoteWithBudget } from './src/core/expandNote';
import { parseMarkdown } from './src/core/blockParser';
import { sliceLines } from './src/core/lineSlice';
import { getBlockTitle, measureSubtree } from './src/core/render';
import { ownGet } from './index-store';
import {
	dedupeUuids,
	loadPartial,
	num,
	parseNonNegativeNumber,
	parsePositiveInt,
	refreshGraphContext,
	str,
	type CliArgs,
	type GraphContext,
} from './cli-multi';
import {
	findUuidInOtherGraphs,
	formatCrossGraphHints,
	resolveCliFile,
	resolveScopedContexts,
} from './cli-router';

/** 执行 `blockRef`（按行读 + 按 UUID 读）。 */
export function cmdBlockRef(args: CliArgs, contexts: GraphContext[]): void {
	const { positional, opts } = args;
	const graphSelector = str(opts.graph);
	const isMulti = contexts.length > 1;
	const maxDepth = Math.trunc(parseNonNegativeNumber(opts.depth, '--depth', 3));

	// 按行读：与按 UUID 读是两条并列路径，必须在 UUID 校验前分流。
	if (str(opts.file) && opts.start !== undefined) {
		const rawStart = num(opts.start);
		if (rawStart === undefined || rawStart < 1) {
			throw new Error(`参数 --start 必须是 >= 1 的行号，收到：${String(opts.start)}`);
		}
		const rawEnd = opts.end !== undefined ? num(opts.end) : undefined;
		if (opts.end !== undefined && (rawEnd === undefined || rawEnd < 1)) {
			throw new Error(`参数 --end 必须是 >= 1 的行号，收到：${String(opts.end)}`);
		}
		if (rawEnd !== undefined && rawEnd < rawStart) {
			throw new Error(`参数 --end（${rawEnd}）不能小于 --start（${rawStart}）`);
		}

		const resolved = resolveCliFile(contexts, str(opts.file)!, graphSelector, opts);
		const { ctx, rel, absPath, displayPath } = resolved;

		const lineContent = fs.readFileSync(absPath, 'utf8');
		const lineParsed = parseMarkdown(rel, lineContent, { tabSize: 4 });

		// CLI 参数按 1-based 收，内部统一 0-based。
		const startLine = Math.trunc(rawStart) - 1;
		if (startLine >= lineParsed.lines.length) {
			throw new Error(
				`起始行 ${startLine + 1} 超出该笔记（共 ${lineParsed.lines.length} 行）`,
			);
		}
		const endLine =
			rawEnd !== undefined
				? Math.trunc(rawEnd) - 1
				: Math.max(0, lineParsed.lines.length - 1);

		const slice = sliceLines(lineParsed, startLine, endLine);
		if (slice.lines.length === 0) {
			throw new Error(`请求的行范围超出该笔记（共 ${lineParsed.lines.length} 行）`);
		}

		// slice.references 的行号已是切片相对坐标，可直接喂给展开器。
		const lineStart = [rel];
		const missingInOwner: string[] = [];
		for (const hit of slice.references) {
			const targets = ownGet(ctx.index.ids, hit.uuid) ?? [];
			if (targets.length > 0) {
				for (const target of targets) lineStart.push(target);
			} else {
				missingInOwner.push(hit.uuid);
			}
		}

		const lineGraph = loadPartial(ctx.root, ctx.index, lineStart, maxDepth);
		const lineBudget = parsePositiveInt(opts.max, '--max', 20000);

		const lineResult = buildExpandedNoteWithBudget(
			{ lines: slice.lines, references: slice.references },
			{
				includeHeader: false,
				maxChars: lineBudget,
				resolve: (uuid) =>
					resolveBlock(lineGraph, uuid, {
						includeChildren: true,
						maxDepth,
						maxChars: Math.min(lineBudget, 8000),
					}).text,
			},
		);

		const header = [
			`${displayPath} 第 ${slice.startLine + 1}–${slice.endLine + 1} 行（共 ${slice.lines.length} 行）`,
			slice.expanded ? '（已对齐到完整块边界）' : '',
			`本范围内 ${slice.absoluteReferences.length} 处引用，展开 ${lineResult.expandedCount} 处。`,
		]
			.filter(Boolean)
			.join('\n');

		if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);

		const crossHints = formatCrossGraphHints(contexts, ctx, missingInOwner);
		const suffix = crossHints.length > 0 ? `\n\n${crossHints.join('\n')}` : '';
		console.log(
			`${header}\n\n── 第 ${slice.startLine + 1}–${slice.endLine + 1} 行原文 ──\n${lineResult.text}${suffix}`,
		);

		if (lineResult.skipped.length > 0) {
			console.error(
				`\n[预算不足，${lineResult.skipped.length} 处引用未展开。缩小行范围，或用 blockRef 按 UUID 单独读。]`,
			);
		}
		return;
	}

	const uuids = dedupeUuids(positional);
	if (uuids.length === 0) {
		if (str(opts.file)) {
			throw new Error(
				'按行读需要 --start：例如 blockRef --file "pages/示例笔记.md" --start 100 --end 120',
			);
		}
		throw new Error('需要至少一个 UUID，或用 --file + --start 按行读');
	}

	const scoped = resolveScopedContexts(contexts, graphSelector);
	const totalBudget = parsePositiveInt(opts.max, '--max', 60000);

	// 判断哪些 UUID 在全部目标图谱里都未命中。
	const findMissing = (): string[] =>
		uuids.filter((u) => !scoped.some((ctx) => (ownGet(ctx.index.ids, u)?.length ?? 0) > 0));

	let missing = findMissing();
	// 只要有任意一个请求的 UUID 未命中（而非全部未命中），就触发一次 --fresh 复查。
	if (missing.length > 0 && !opts.fresh) {
		for (const ctx of scoped) {
			refreshGraphContext(ctx, { ...opts, fresh: true });
		}
		missing = findMissing();
	}

	if (opts.verbose) {
		for (const ctx of scoped) {
			console.error(`[${ctx.displayName}] ${ctx.note}`);
		}
	}

	// 单图谱：保持原有输出格式不变；若因 --graph 限定导致未命中但存在于他库，附加提示。
	if (!isMulti || scoped.length === 1) {
		const ctx = scoped[0]!;
		const rels: string[] = [];
		for (const u of uuids) {
			const list = ownGet(ctx.index.ids, u);
			if (list && list.length > 0) rels.push(...list);
		}
		const graph = loadPartial(ctx.root, ctx.index, rels, maxDepth);
		const results = resolveBlocks(graph, uuids, {
			includeChildren: !opts.compact,
			compact: !!opts.compact,
			maxDepth,
			maxChars: totalBudget,
		});
		const sections: string[] = results.map((r) => r.text);
		if (missing.length > 0) {
			const hintLines = isMulti
				? missing.map((u) => {
						const others = findUuidInOtherGraphs(
							contexts,
							new Set([ctx.canonicalKey]),
							u,
						);
						return others.length > 0
							? `- ${u}（提示：存在于其他已加载图谱：${others.join('、')}，跨图谱不渲染）`
							: `- ${u}`;
					})
				: missing.map((u) => `- ${u}`);
			sections.push(
				`以下 UUID 在${isMulti ? `图谱 [${ctx.displayName}]` : '笔记库'}中不存在（可能是过期引用）：\n${hintLines.join('\n')}`,
			);
		}
		console.log(sections.join('\n\n'));
		return;
	}

	// 多图谱：逐图谱查找并全部列出，严格共享/递减 --max 总预算。
	let remainingBudget = totalBudget;
	const sections: string[] = [];
	const scopedKeys = new Set(scoped.map((c) => c.canonicalKey));

	for (const uuid of uuids) {
		if (remainingBudget <= 0) {
			sections.push('（本次调用的输出预算已用尽，后续 UUID 未解析。）');
			break;
		}
		const matchingCtxs = scoped.filter((ctx) => (ownGet(ctx.index.ids, uuid)?.length ?? 0) > 0);
		if (matchingCtxs.length === 0) {
			continue;
		}
		for (const ctx of matchingCtxs) {
			const prefix = `**[${ctx.displayName}]**\n\n`;
			// 先扣除图谱标题前缀长度，避免多库输出总长度超过 --max 或残留空标题。
			const blockBudget = remainingBudget - prefix.length;
			if (blockBudget <= 0) {
				remainingBudget = 0;
				break;
			}
			const rels = ownGet(ctx.index.ids, uuid) ?? [];
			const graph = loadPartial(ctx.root, ctx.index, rels, maxDepth);
			const res = resolveBlock(graph, uuid, {
				includeChildren: !opts.compact,
				compact: !!opts.compact,
				maxDepth,
				maxChars: blockBudget,
			});
			// 预算耗尽导致空输出时绝不打印空的 **[图谱名]** 标题。
			if (!res.text) {
				remainingBudget = 0;
				break;
			}
			const entryText = `${prefix}${res.text}`;
			sections.push(entryText);
			// 按实际拼接文本（含前缀）扣减总预算，保持与剩余额度一致。
			remainingBudget = Math.max(0, remainingBudget - entryText.length);
			if (res.truncated) {
				remainingBudget = 0;
				break;
			}
		}
	}

	if (missing.length > 0) {
		const hintLines = missing.map((u) => {
			const others = findUuidInOtherGraphs(contexts, scopedKeys, u);
			return others.length > 0
				? `- ${u}（提示：存在于其他已加载图谱：${others.join('、')}，跨图谱不渲染）`
				: `- ${u}`;
		});
		sections.push(
			`以下 UUID 在目标图谱中不存在（可能是过期引用）：\n${hintLines.join('\n')}`,
		);
	}

	console.log(sections.join('\n\n'));
}

/** 执行 `blockNote`（完整展开 + `--summary` 摘要）。 */
export function cmdBlockNote(args: CliArgs, contexts: GraphContext[]): void {
	const { positional, opts } = args;
	const graphSelector = str(opts.graph);
	const resolved = resolveCliFile(contexts, positional[0] ?? '', graphSelector, opts);
	const { ctx, rel, absPath, displayPath } = resolved;

	const content = fs.readFileSync(absPath, 'utf8');
	const parsed = parseMarkdown(rel, content, { tabSize: 4 });

	const start = [rel];
	for (const hit of parsed.references) {
		for (const target of ownGet(ctx.index.ids, hit.uuid) ?? []) start.push(target);
	}
	const maxDepth = Math.trunc(parseNonNegativeNumber(opts.depth, '--depth', 3));
	const graph = loadPartial(ctx.root, ctx.index, start, maxDepth);

	// summary 模式：只给目标首行 + 子块数 + 字符数，不做展开。
	if (opts.summary) {
		const parts: string[] = [
			`# ${displayPath}`,
			`${parsed.lines.length} 行原文，共 ${parsed.references.length} 处块引用。`,
		];

		if (parsed.references.length === 0) {
			parts.push('这篇笔记没有块引用。');
			console.log(parts.join('\n\n'));
			return;
		}

		parts.push(
			'每处引用只给目标块首行与规模。要读全文用 blockRef 传 UUID，或按行读用 --start/--end。',
		);

		const items: string[] = [];
		const excludeOwner = new Set([ctx.canonicalKey]);
		for (const hit of parsed.references) {
			const targets = ownGet(ctx.index.ids, hit.uuid) ?? [];
			if (targets.length === 0) {
				const others =
					contexts.length > 1
						? findUuidInOtherGraphs(contexts, excludeOwner, hit.uuid)
						: [];
				const hint =
					others.length > 0
						? `（注：存在于图谱 ${others.join('、')}，跨图谱不渲染）`
						: '';
				// 保持行首 `- 第 ` 不变，确保下方截断计数 `startsWith('- 第 ')` 准确。
				items.push(`- 第 ${hit.line + 1} 行 \`${hit.uuid}\` → ⚠ 目标块不存在${hint}`);
				continue;
			}
			const targetRel = targets[0]!;
			const targetParsed = graph.getParsedFile(targetRel);
			if (!targetParsed) {
				items.push(`- 第 ${hit.line + 1} 行 \`${hit.uuid}\` → （块数据缺失）`);
				continue;
			}
			const blockIndex = (targetParsed.blocksById.get(hit.uuid) ?? [])[0];
			if (blockIndex === undefined) {
				items.push(`- 第 ${hit.line + 1} 行 \`${hit.uuid}\` → ⚠ 目标块不存在`);
				continue;
			}
			const block = targetParsed.blocks[blockIndex];
			const title = block ? getBlockTitle(block.ownLines[0] ?? '') : '';
			const size = block ? measureSubtree(targetParsed, blockIndex) : { lines: 0, chars: 0 };
			const childCount = block ? block.children.length : 0;
			const dup = targets.length > 1 ? `（另有 ${targets.length - 1} 处重复定义）` : '';
			items.push(
				`- 第 ${hit.line + 1} 行 \`${hit.uuid}\` → ${title} (${childCount} 子块, ${size.chars} 字符)${dup}`,
			);
		}

		parts.push(items.join('\n'));
		const body = parts.join('\n\n');

		// 与 VS Code 版对齐：maxOutputChars(20000) + tailReserveMargin(600)
		const cap = 20600;
		if (body.length > cap) {
			const kept = body.slice(0, cap);
			const lastBreak = kept.lastIndexOf('\n');
			const clipped = lastBreak > 0 ? kept.slice(0, lastBreak) : kept;
			const shown = clipped.split('\n').filter((l) => l.startsWith('- 第 ')).length;
			console.log(
				clipped +
					`\n\n⚠ 共 ${parsed.references.length} 处引用，只显示了 ${shown} 处（输出上限）。` +
					`要看完整清单，按行分段读这篇笔记，或用 blockRef 逐个读。`,
			);
			return;
		}

		if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);
		console.log(body);
		return;
	}

	const budget = parsePositiveInt(opts.max, '--max', 60000);
	const missingInOwner = parsed.references
		.filter((hit) => (ownGet(ctx.index.ids, hit.uuid)?.length ?? 0) === 0)
		.map((hit) => hit.uuid);

	const result = buildExpandedNoteWithBudget(
		{ lines: parsed.lines, references: parsed.references },
		{
			includeHeader: true,
			fileName: displayPath,
			maxChars: budget,
			resolve: (uuid) =>
				resolveBlock(graph, uuid, {
					includeChildren: true,
					maxDepth,
					maxChars: Math.min(budget, 8000),
				}).text,
		},
	);

	if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);
	const crossHints = formatCrossGraphHints(contexts, ctx, missingInOwner);
	const suffix = crossHints.length > 0 ? `\n\n${crossHints.join('\n')}` : '';
	console.log(`${result.text}${suffix}`);
	if (result.skipped.length > 0) {
		console.error(
			`\n[预算不足，${result.skipped.length} 处引用未展开，行号：${result.skipped
				.map((s) => s.line + 1)
				.join(', ')}]`,
		);
	}
}
