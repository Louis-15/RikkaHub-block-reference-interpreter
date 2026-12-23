#!/usr/bin/env node
/**
 * bri — block reference interpreter CLI（支持单图谱与多图谱并行管理）
 *
 * 索引只存「位置」，不存「内容」：索引过期最坏多扫一次文件，
 * 不会把旧内容当成新内容返回。
 */
import { setTranslator } from './src/core/i18n';
import {
	loadGraphContexts,
	resolveCliGraphRoots,
	str,
	type CliArgs,
} from './cli-multi';
import { cmdBlockNote, cmdBlockRef } from './cli-read-commands';
import {
	cmdBlockBacklinks,
	cmdBlockCheck,
	cmdBlockFind,
	cmdBlockNewId,
	cmdIndex,
	cmdStats,
} from './cli-query-commands';

// ─────────────────────────── 轻量中文路由译文 ───────────────────────────

/**
 * 仅内联 `graphFileRouter.ts` 使用到的 7 条文案，避免把 20KB 的 VS Code l10n JSON
 * 打包进手机端 `bri.js`。第 6 条把 VS Code 的 `graphRoot` 改译为 CLI 的 `--graph`。
 */
const CLI_ZH_MESSAGES: Record<string, string> = {
	'(not detected)': '（未识别）',
	'Graph root "{0}" is not loaded. Currently indexed graph roots:\n  - {1}':
		'图谱根目录「{0}」未加载。当前已索引的图谱根目录：\n  - {1}',
	'Path "{0}" is outside the specified graph root "{1}".':
		'路径「{0}」不在指定的图谱根目录「{1}」内。',
	'Cannot read file: {0}\nCheck that the path is correct. Currently indexed graph roots:\n  - {1}':
		'无法读取文件：{0}\n请检查路径是否正确。当前已索引的图谱根目录：\n  - {1}',
	'Cannot read file: {0}\nCheck that the path is correct. The graph root is: {1}':
		'无法读取文件：{0}\n请检查路径是否正确。图谱根目录是：{1}',
	'Relative path "{0}" matches files in multiple graphs. Pass an absolute path or specify graphRoot to disambiguate:\n{1}':
		'相对路径「{0}」同时命中了多个图谱里的文件，请传入绝对路径或指定 --graph 消歧：\n{1}',
	'Cannot find "{0}" in any indexed graph. Check the path or pass an absolute path. Currently indexed graph roots:\n  - {1}':
		'在任何已索引图谱中都找不到「{0}」。请检查路径或传入绝对路径。当前已索引的图谱根目录：\n  - {1}',
};

function interpolate(message: string, args: Array<string | number>): string {
	if (args.length === 0) return message;
	return message.replace(/\{(\d+)\}/g, (placeholder, index: string) => {
		const value = args[Number(index)];
		return value === undefined ? placeholder : String(value);
	});
}

export function installCliTranslator(): void {
	setTranslator((message, ...args) => {
		const template = Object.hasOwn(CLI_ZH_MESSAGES, message)
			? CLI_ZH_MESSAGES[message]!
			: message;
		// 未命中的 key 必须继续做占位符插值后直通返回，不能丢掉 {0}。
		return interpolate(template, args);
	});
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
]);

/**
 * 严格解析 CLI 参数：
 * - 显式区分布尔 flag 与值 flag，防止 `--summary pages/x.md` 吞掉位置参数；
 * - 支持 `--key=value` 等号写法与 `--` 分隔符；
 * - `--root` / `--roots` 独立收集为数组（支持重复 `--root`）；
 * - 显式拦截未知 `--flag`（特别是 VS Code 版迁移来的 `--graphRoot`）与缺值参数。
 */
export function parseArgs(argv: string[]): CliArgs {
	const [cmd = 'help', ...rest] = argv;
	const positional: string[] = [];
	const opts: Record<string, string | boolean> = {};
	const roots: string[] = [];
	const rootsList: string[] = [];
	let explicitRootFlag = false;
	let stopFlags = false;

	const recordValue = (key: string, value: string): void => {
		if (key === 'root') {
			roots.push(value);
			explicitRootFlag = true;
		} else if (key === 'roots') {
			rootsList.push(value);
			explicitRootFlag = true;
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
			if (key.toLowerCase() === 'graphroot') {
				throw new Error(`未知参数 --${key}；CLI 请改用 --graph <名称或路径>`);
			}
			throw new Error(`未知参数 --${key}（用 bri help 查看支持的参数）`);
		}

		if (hasInlineValue) {
			if (inlineValue.length === 0 && (key === 'root' || key === 'roots' || key === 'graph')) {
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

	return { cmd, positional, opts, roots, rootsList, explicitRootFlag };
}

// ─────────────────────────── 帮助与入口 ───────────────────────────

function printHelp(): void {
	console.log(`bri — 块引用解读工具（Tine / Logseq，支持多图谱）

用法:
  bri <命令> [参数] --root <笔记库根目录> [--root <另一库>] [--graph <名称或路径>] [--fresh]

命令:
  index                       重建索引（多图谱输出汇总与明细）
  stats                       索引与笔记库统计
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
