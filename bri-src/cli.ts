#!/usr/bin/env node
/**
 * bri — block reference interpreter CLI（支持单图谱、多图谱并行管理与跨笔记检索）
 *
 * 索引只存「位置」，不存「内容」：索引过期最坏多扫一次文件，
 * 不会把旧内容当成新内容返回。
 * `tagList` / `noteFind` 走轻量直读路径，不读写 `index.json`。
 */
import {
	loadGraphContexts,
	resolveCliGraphRoots,
	str,
	type CliArgs,
} from './cli-multi';
import { installCliTranslator } from './cli-i18n';
import { cmdNoteFind, cmdTagList, createNoteGraphTargets } from './cli-note-commands';
import { cmdBlockNote, cmdBlockRef } from './cli-read-commands';
import {
	cmdBlockBacklinks,
	cmdBlockCheck,
	cmdBlockFind,
	cmdBlockNewId,
	cmdIndex,
	cmdStats,
} from './cli-query-commands';

// 保持既有测试 `import { installCliTranslator, parseArgs } from '../../cli'` 100% 兼容。
export { installCliTranslator };

/** 扩展 `CliArgs` 以支持重复 `--tags`，无需修改已达 420 行的 `cli-multi.ts`。 */
export interface ParsedCliArgs extends CliArgs {
	/** 重复 `--tags` 收集到的原始标签参数列表（后续由 `splitTagsValues` 拆逗号并保留顿号）。 */
	tags: string[];
}

// ─────────────────────────── 参数解析 ───────────────────────────

const BOOLEAN_FLAGS = new Set([
	'summary',
	'headings',
	'outline',
	'compact',
	'fresh',
	'rebuild',
	'verbose',
	'help',
	'issues',
	'include-issues',
	'include-children',
	'no-content',
	'include-content',
]);

const VALUE_FLAGS = new Set([
	'root',
	'roots',
	'graph',
	'cache',
	'ttl',
	'file',
	'start',
	'end',
	'depth',
	'max',
	'query',
	'limit',
	'level',
	'outline-depth',
	'count',
	'tags',
	'tag-mode',
	'related-to',
	'in-moc',
	'moc-depth',
	'max-moc-depth',
]);

/** 必须拒绝 `=` 后空值的关键值参数。 */
const NON_EMPTY_VALUE_FLAGS = new Set([
	'root',
	'roots',
	'graph',
	'tags',
	'tag-mode',
	'related-to',
	'in-moc',
]);

/** 拦截高频 camelCase / 单数误用并给出准确 CLI flag 指引。 */
const UNKNOWN_FLAG_HINTS: Record<string, string> = {
	graphroot: '--graph <名称或路径>',
	inmoc: '--in-moc <目录页>',
	relatedto: '--related-to <笔记或概念>',
	tagmode: '--tag-mode <all|any>',
	includechildren: '--include-children',
	includeissues: '--issues',
	maxmocdepth: '--moc-depth <N>',
	includecontent: '--no-content（或 --include-content=false）',
	tag: '--tags <标签>',
};

/**
 * 严格解析 CLI 参数：
 * - 显式区分布尔 flag 与值 flag，防止 `--summary pages/x.md` / `--include-children 人物` 吞掉位置参数；
 * - 支持 `--key=value` 等号写法与 `--` 分隔符；
 * - `--root` / `--roots` / `--tags` 独立收集为数组（重复传入不会互相覆盖）；
 * - 显式拦截未知 `--flag`（特别是 VS Code 版迁移来的 camelCase 参数名）与缺值参数。
 */
export function parseArgs(argv: string[]): ParsedCliArgs {
	const [cmd = 'help', ...rest] = argv;
	const positional: string[] = [];
	const opts: Record<string, string | boolean> = {};
	const roots: string[] = [];
	const rootsList: string[] = [];
	const tags: string[] = [];
	let explicitRootFlag = false;
	let stopFlags = false;

	const recordValue = (key: string, value: string): void => {
		if (key === 'root') {
			roots.push(value);
			explicitRootFlag = true;
		} else if (key === 'roots') {
			rootsList.push(value);
			explicitRootFlag = true;
		} else if (key === 'tags') {
			tags.push(value);
		} else {
			opts[key] = value;
		}
	};

	for (let i = 0; i < rest.length; i++) {
		const token = rest[i]!;
		if (stopFlags) {
			positional.push(token);
			continue;
		}
		if (token === '--') {
			stopFlags = true;
			continue;
		}
		if (!token.startsWith('--')) {
			positional.push(token);
			continue;
		}

		const eqIndex = token.indexOf('=');
		const key = eqIndex >= 0 ? token.slice(2, eqIndex) : token.slice(2);
		const hasInlineValue = eqIndex >= 0;
		const inlineValue = hasInlineValue ? token.slice(eqIndex + 1) : '';

		if (BOOLEAN_FLAGS.has(key)) {
			if (hasInlineValue) {
				if (inlineValue === 'true') opts[key] = true;
				else if (inlineValue === 'false') opts[key] = false;
				else throw new Error(`布尔参数 --${key} 不接受值：${inlineValue}`);
			} else {
				opts[key] = true;
			}
			continue;
		}

		if (!VALUE_FLAGS.has(key)) {
			const hint = UNKNOWN_FLAG_HINTS[key.toLowerCase()];
			if (hint) {
				throw new Error(`未知参数 --${key}；CLI 请改用 ${hint}`);
			}
			throw new Error(`未知参数 --${key}（用 bri help 查看支持的参数）`);
		}

		if (hasInlineValue) {
			if (inlineValue.length === 0 && NON_EMPTY_VALUE_FLAGS.has(key)) {
				throw new Error(`参数 --${key} 缺少值`);
			}
			recordValue(key, inlineValue);
			continue;
		}

		const next = rest[i + 1];
		if (next === undefined || next.startsWith('--')) {
			throw new Error(`参数 --${key} 缺少值`);
		}
		recordValue(key, next);
		i++;
	}

	return { cmd, positional, opts, roots, rootsList, explicitRootFlag, tags };
}

// ─────────────────────────── 帮助与入口 ───────────────────────────

function printHelp(): void {
	console.log(`bri — 块引用解读与跨笔记检索工具（Tine / Logseq，支持多图谱）

用法:
  bri <命令> [参数] --root <笔记库根目录> [--root <另一库>] [--graph <名称或路径>] [--fresh]

命令:
  index                       重建索引（多图谱输出汇总与明细）
  stats                       索引与笔记库统计
  tagList [--issues]          列出受控标签大纲与已登记目录页大纲（--issues 体检，--limit N --max N）
  noteFind [检索参数]         跨笔记检索（目录骨架、标签树、6 信号关联、概念桥梁）
                              --query "词1 词2"  空格分隔短词，严格 AND + 共现排序
                              --tags "A,B"       前言区 tags::（可重复；不拆中文顿号「、」）
                              --tag-mode all|any 标签匹配模式（默认 all）
                              --include-children 按 tag-tree.md 展开子孙标签
                              --in-moc <目录页>  看骨架，或叠加 --query/--tags 穿透搜索
                              --moc-depth N      目录递归深度（1–5，默认 3）
                              --related-to <目标> 互链/块引用/兄弟/共享标签/概念桥梁
                              --no-content       关闭正文匹配，仅搜标题/标签/目录结构
                              --limit N --max N  条数（1–50，默认 20）与字符预算（默认 20000）
  blockRef <uuid...>          按 UUID 读块及全部子块（--compact --depth N --max N）
  blockRef --file X --start N --end M
                              按行读一节（范围内引用就地展开，--end 省略则读到末尾）
  blockNote <文件>            整篇展开块引用（--max N）
  blockNote <文件> --summary  引用规模摘要（不展开，通常远低于输出上限）
  blockBacklinks <uuid>       查谁引用了这个块（多图谱列出有定义或有引用的图谱）
  blockFind --query X         搜块（--file P --limit N；多库建议加 --graph 限定）
  blockFind --file X --outline
                              笔记目录（行范围 + 引用数，--outline-depth N）
  blockFind --file X --headings --level N
                              标题清单（只要第 N 级）
  blockCheck <文件>           审计 id:: 与引用（多图谱附带跨库提示）
  blockNewId [--count N]      生成新的块 ID 与引用文本（跨全部图谱与同批查重）

层级参数（语义相反，不要混用）:
  --level N           配 --headings：**只要**第 N 级（精确匹配）
  --outline-depth N   配 --outline：**列到**第 N 级（上限匹配）

多图谱与通用参数:
  --root <目录>   笔记库根目录，可重复传入（如 --root /a --root /b）；
                  含逗号或分号的目录名请务必用重复 --root，不要用 --roots
  --roots <列表>  逗号 / 分号 / 换行分隔的多个根目录（或环境变量 BRI_ROOTS）
  --graph <选择>  限定或消歧单个图谱（接受根路径、唯一展示名或唯一目录名）
  --cache <文件>  单图谱直接读写该文件；多图谱派生 <name>-<hash>.json；
                  默认按图谱独立存放在 ~/.cache/bri/graphs/<hash>.json
  --ttl <秒>      索引缓存有效期，默认 30 秒
  --fresh         强制校验索引（跳过 TTL）
  --verbose       在 stderr 输出索引命中 / 校验信息
`);
}

async function main(): Promise<void> {
	installCliTranslator();
	const args = parseArgs(process.argv.slice(2));
	const { cmd, opts } = args;

	if (cmd === 'help' || cmd === '--help' || cmd === '-h' || opts.help) {
		printHelp();
		return;
	}

	const { roots, skippedRoots, warnings } = resolveCliGraphRoots(args);
	for (const s of skippedRoots) {
		console.error(`警告：已跳过失效根目录「${s.root}」（${s.reason}）`);
	}
	for (const w of warnings) {
		console.error(w);
	}

	// `tagList` / `noteFind` 不依赖 `index.json`：提前分流走轻量直读路径，避免冷缓存双倍解析。
	if (cmd === 'tagList' || cmd === 'noteFind') {
		const targets = createNoteGraphTargets(roots);
		if (cmd === 'tagList') {
			await cmdTagList(args, targets);
		} else {
			await cmdNoteFind(args, targets);
		}
		return;
	}

	const loadOpts = cmd === 'index' ? { ...opts, rebuild: true, fresh: true } : opts;
	const contexts = loadGraphContexts(roots, loadOpts, str(opts.cache));

	switch (cmd) {
		case 'index':
			cmdIndex(contexts, skippedRoots);
			return;
		case 'stats':
			cmdStats(contexts, skippedRoots);
			return;
		case 'blockRef':
			cmdBlockRef(args, contexts);
			return;
		case 'blockNote':
			cmdBlockNote(args, contexts);
			return;
		case 'blockBacklinks':
			cmdBlockBacklinks(args, contexts);
			return;
		case 'blockFind':
			await cmdBlockFind(args, contexts);
			return;
		case 'blockCheck':
			await cmdBlockCheck(args, contexts);
			return;
		case 'blockNewId':
			cmdBlockNewId(args, contexts);
			return;
		default:
			throw new Error(`未知命令：${cmd}（用 bri help 查看）`);
	}
}

// 仅在作为 CLI 入口直接运行时执行 main()，方便单测 import parseArgs / installCliTranslator。
if (typeof require !== 'undefined' && require.main === module) {
	main().catch((err) => {
		console.error(`错误：${err instanceof Error ? err.message : String(err)}`);
		process.exit(1);
	});
}
