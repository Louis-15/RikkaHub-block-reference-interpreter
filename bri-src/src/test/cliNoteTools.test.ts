import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseArgs } from '../../cli';
import { loadAssistantTrees, readAssistantOutlineFile } from '../../cli-assistant-files';
import { CLI_ZH_MESSAGES, installCliTranslator } from '../../cli-i18n';
import { cmdBlockBacklinks } from '../../cli-query-commands';
import { createNoteGraphTargets, cmdNoteFind, cmdTagList, splitTagsValues, truncateOutput } from '../../cli-note-commands';
import { loadGraphContexts } from '../../cli-multi';
import { walkMarkdown } from '../../index-store';

/** 创建临时测试目录并自动登记清理。 */
const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

/** 写入测试文件（自动建父目录）。 */
function writeFile(root: string, rel: string, content: string): string {
	const abs = path.join(root, rel);
	fs.mkdirSync(path.dirname(abs), { recursive: true });
	fs.writeFileSync(abs, content, 'utf8');
	return abs;
}

/** 捕获 `cmdTagList` / `cmdNoteFind` 的 stdout 输出。 */
async function captureStdout(fn: () => Promise<void>): Promise<string> {
	const lines: string[] = [];
	const spy = vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
		lines.push(args.map((a) => String(a)).join(' '));
	});
	try {
		await fn();
	} finally {
		spy.mockRestore();
	}
	return lines.join('\n');
}

/** 构造最小双图谱沙盒（均含 tag-tree.md、moc-tree.md 与概念桥梁）。 */
function buildSampleVaultA(root: string): void {
	writeFile(
		root,
		'outline-assistant/tag-tree.md',
		'\uFEFF- #人物\n  - #人设\n- 喜剧、笑点\n',
	);
	writeFile(
		root,
		'outline-assistant/moc-tree.md',
		'- 总目录\n  - 谍战\n',
	);
	writeFile(
		root,
		'pages/总目录.md',
		'- [[谍战]]\n',
	);
	writeFile(
		root,
		'pages/谍战.md',
		'- ## 情报战\n  - [[审讯技巧]]\n  - [[潜伏]]\n',
	);
	writeFile(
		root,
		'pages/审讯技巧.md',
		'tags:: 人物，人设，喜剧、笑点\n\n- 审讯时的心理施压与欲扬先抑。\n- 参考 [[情绪锚点]] 与 [[潜伏]]。\n',
	);
	writeFile(
		root,
		'pages/潜伏.md',
		'tags:: 人物\n\n- 谍战潜伏的节奏控制与爽感释放。\n- 提到 [[情绪锚点]] 与 [[未建页概念]]。\n',
	);
	writeFile(
		root,
		'pages/傲娇.md',
		'tags:: 人物，人设\n\n- 傲娇人设的反差魅力。\n- 与 [[审讯技巧]] 的情绪拉扯相似，也提及 [[未建页概念]]。\n',
	);
	writeFile(
		root,
		'pages/空占位.md',
		'',
	);
	writeFile(
		root,
		'pages/引用空占位.md',
		'tags:: 人物\n\n- 这里引用了 [[空占位]] 和 [[未建页概念]]。\n',
	);
}

function buildSampleVaultB(root: string): void {
	writeFile(
		root,
		'outline-assistant/tag-tree.md',
		'- 写法\n  - 节奏\n',
	);
	writeFile(
		root,
		'outline-assistant/moc-tree.md',
		'- 技巧总览\n  - 爽点\n',
	);
	writeFile(
		root,
		'pages/技巧总览.md',
		'- [[爽点]]\n',
	);
	writeFile(
		root,
		'pages/爽点.md',
		'- [[期待感]]\n',
	);
	writeFile(
		root,
		'pages/期待感.md',
		'tags:: 写法，节奏\n\n- 欲扬先抑制造顶级爽感，并提及 [[未建页概念]]。\n',
	);
	writeFile(
		root,
		'pages/傲娇.md',
		'tags:: 写法\n\n- 乙库的同名傲娇笔记，偏重喜剧反差。\n',
	);
}

beforeEach(() => {
	installCliTranslator();
});

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!;
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

describe('parseArgs 跨笔记参数与误用拦截', () => {
	it('支持重复 --tags 且不会吞掉位置参数，含顿号标签原样保留', () => {
		const parsed = parseArgs([
			'noteFind',
			'--tags',
			'人物',
			'--tags',
			'喜剧、笑点，人设',
			'--include-children',
			'--no-content',
			'欲扬先抑',
		]);
		expect(parsed.cmd).toBe('noteFind');
		expect(parsed.tags).toEqual(['人物', '喜剧、笑点，人设']);
		expect(splitTagsValues(parsed.tags)).toEqual(['人物', '喜剧、笑点', '人设']);
		expect(parsed.opts['include-children']).toBe(true);
		expect(parsed.opts['no-content']).toBe(true);
		expect(parsed.positional).toEqual(['欲扬先抑']);
	});

	it('拒绝显式空标签与关键 flag 的空等号值', () => {
		expect(() => parseArgs(['noteFind', '--tags='])).toThrow(/缺少值/);
		expect(() => parseArgs(['noteFind', '--in-moc='])).toThrow(/缺少值/);
		expect(() => parseArgs(['noteFind', '--related-to='])).toThrow(/缺少值/);
		expect(() => parseArgs(['noteFind', '--tag-mode='])).toThrow(/缺少值/);
		expect(() => splitTagsValues(['   ', ',,,'])).toThrow(/不能为空/);
	});

	it('拦截高频 camelCase 与单数误用并给出 CLI flag 指引', () => {
		const cases: Array<[string, RegExp]> = [
			['--graphRoot', /--graph/],
			['--inMoc', /--in-moc/],
			['--relatedTo', /--related-to/],
			['--tagMode', /--tag-mode/],
			['--includeChildren', /--include-children/],
			['--includeIssues', /--issues/],
			['--maxMocDepth', /--moc-depth/],
			['--includeContent', /--no-content/],
			['--tag', /--tags/],
		];
		for (const [flag, pattern] of cases) {
			expect(() => parseArgs(['noteFind', flag, 'x'])).toThrow(pattern);
		}
	});
});

describe('cli-i18n 静态防漏键与参数名审计', () => {
	it('12 个新 core 模块与路由模块的 t() 字面量键 100% 覆盖且无桌面端参数名残留', () => {
		const briSrcDir = path.resolve(__dirname, '../..');
		const files = [
			path.join(briSrcDir, 'src/core/graphFileRouter.ts'),
			path.join(briSrcDir, 'src/core/pageTags.ts'),
			path.join(briSrcDir, 'src/core/outlineListTree.ts'),
			path.join(briSrcDir, 'src/core/tagLint.ts'),
			path.join(briSrcDir, 'src/core/noteSignals.ts'),
			path.join(briSrcDir, 'src/core/noteLinks.ts'),
			path.join(briSrcDir, 'src/core/mocIndex.ts'),
			path.join(briSrcDir, 'src/core/mocScoring.ts'),
			path.join(briSrcDir, 'src/core/noteSearchTypes.ts'),
			path.join(briSrcDir, 'src/core/noteSearchScoring.ts'),
			path.join(briSrcDir, 'src/core/noteSearchMoc.ts'),
			path.join(briSrcDir, 'src/core/noteSearch.ts'),
			path.join(briSrcDir, 'src/core/noteSearchRender.ts'),
			path.join(briSrcDir, 'cli-note-commands.ts'),
		];

		const keyRe = /\bt\(\s*(['"])((?:\\.|(?!\1)[\s\S])*?)\1/g;
		const missing: string[] = [];
		for (const file of files) {
			const content = fs.readFileSync(file, 'utf8');
			let match: RegExpExecArray | null;
			while ((match = keyRe.exec(content)) !== null) {
				const key = match[2]!
					.replace(/\\n/g, '\n')
					.replace(/\\'/g, "'")
					.replace(/\\"/g, '"')
					.replace(/\\\\/g, '\\');
				// 跳过注释里的示意占位符 `t('英文原文', ...)`
				if (key === '英文原文') continue;
				if (!Object.hasOwn(CLI_ZH_MESSAGES, key)) {
					missing.push(`${path.basename(file)}: ${key}`);
				}
			}
		}
		expect(missing).toEqual([]);

		// 校验译文中不残留 VS Code 桌面端工具/参数名
		const forbidden = ['#noteFind', 'graphRoot', 'inMoc', 'relatedTo', 'tagMode', 'includeChildren', 'maxMocDepth'];
		const leaked: string[] = [];
		for (const [k, v] of Object.entries(CLI_ZH_MESSAGES)) {
			for (const token of forbidden) {
				if (v.includes(token)) {
					leaked.push(`${k} => 含 ${token}`);
				}
			}
		}
		expect(leaked).toEqual([]);
	});
});

describe('SKILL.md SkillValidator 硬约束与目录纯净性守卫', () => {
	it('frontmatter 合法、纯 LF 且 Skills 目录仅包含运行时文件', () => {
		const skillDir = path.resolve(
			__dirname,
			'../../../Skills/RikkaHub-block-reference-interpreter',
		);
		const skillMdPath = path.join(skillDir, 'SKILL.md');
		const rawBuf = fs.readFileSync(skillMdPath);
		expect(rawBuf.includes(0x0d)).toBe(false);

		const text = rawBuf.toString('utf8');
		const fm = text.match(/^---\n([\s\S]*?)\n---/);
		expect(fm).not.toBeNull();
		const fmBody = fm![1]!;
		expect(fmBody).not.toContain('\t');

		const nameMatch = fmBody.match(/^name:\s*(.+)$/m);
		expect(nameMatch?.[1]?.trim()).toBe('RikkaHub-block-reference-interpreter');

		const descMatch = fmBody.match(/^description:\s*(.+)$/m);
		expect(descMatch).not.toBeNull();
		const desc = descMatch![1]!.trim();
		expect(desc.length).toBeGreaterThan(0);
		expect(desc.length).toBeLessThanOrEqual(1024);
		expect(desc).not.toContain(': ');

		// 枚举目录，确保仅含 SKILL.md、references/grammar.md、scripts/bri.js
		const found: string[] = [];
		const walk = (dir: string): void => {
			for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
				const abs = path.join(dir, entry.name);
				if (entry.isDirectory()) walk(abs);
				else found.push(path.relative(skillDir, abs).replace(/\\/g, '/'));
			}
		};
		walk(skillDir);
		expect(found.sort()).toEqual(['SKILL.md', 'references/grammar.md', 'scripts/bri.js']);
	});
});

describe('cli-assistant-files 与 index-store 排除规则', () => {
	it('剥除 UTF-8 BOM、剥 # 前缀、单根 moc-tree 自动推断总入口且缺失静默降级', () => {
		const vault = makeTempDir('bri-assistant-');
		buildSampleVaultA(vault);

		expect(readAssistantOutlineFile(vault, 'tag-tree.md')?.startsWith('- #人物')).toBe(true);
		const trees = loadAssistantTrees(vault);
		expect(trees.tagTree?.allNodes.has('人物')).toBe(true);
		expect(trees.mocTree?.indexPage).toBe('总目录');

		const emptyVault = makeTempDir('bri-assistant-empty-');
		const emptyTrees = loadAssistantTrees(emptyVault);
		expect(emptyTrees.tagTree).toBeUndefined();
		expect(emptyTrees.mocTree).toBeUndefined();
	});

	it('非标准布局回退全盘扫描时自动跳过 outline-assistant/', () => {
		const vault = makeTempDir('bri-skip-assistant-');
		writeFile(vault, 'note.md', '- 普通笔记\n');
		writeFile(vault, 'outline-assistant/tag-tree.md', '- 人物\n');
		writeFile(vault, 'outline-assistant/moc-tree.md', '- 总目录\n');

		const walked = walkMarkdown(vault).map((e) => e.rel);
		expect(walked).toEqual(['note.md']);
	});
});

describe('cmdTagList 与 cmdNoteFind 端到端行为', () => {
	it('tagList：单库体检显式 0 条项与总入口、拒绝位置参数、且不生成 index.json', async () => {
		const vault = makeTempDir('bri-taglist-');
		buildSampleVaultA(vault);
		const targets = createNoteGraphTargets([vault]);

		const out = await captureStdout(() =>
			cmdTagList(parseArgs(['tagList', '--issues']), targets),
		);
		expect(out).toContain('标签大纲');
		expect(out).toContain('总入口');
		expect(out).toContain('未登记标签：0');
		expect(out).toContain('moc-tree.md 中不存在的目录页：0');
		expect(fs.existsSync(path.join(vault, '.cache'))).toBe(false);

		await expect(
			cmdTagList(parseArgs(['tagList', '人物']), targets),
		).rejects.toThrow(/不接受位置参数/);

		const truncated = truncateOutput('line1-abcdef\nline2-abcdef\nline3-abcdef\nline4-abcdef', 40);
		expect(truncated).toContain('已截断');
		expect(truncated.length).toBeLessThanOrEqual(40);
	});

	it('noteFind：全空 usage、冲突参数拦截、标签展开、*.md 缩写与概念桥梁', async () => {
		const vault = makeTempDir('bri-notefind-');
		buildSampleVaultA(vault);
		const targets = createNoteGraphTargets([vault]);

		// 全空参数输出 CLI 版提示
		const usage = await captureStdout(() => cmdNoteFind(parseArgs(['noteFind']), targets));
		expect(usage).toContain('--in-moc');
		expect(usage).toContain('--related-to');

		// 冲突校验
		await expect(
			cmdNoteFind(parseArgs(['noteFind', '--query', 'a', 'b']), targets),
		).rejects.toThrow(/不能同时传/);
		await expect(
			cmdNoteFind(parseArgs(['noteFind', '--no-content', '--include-content=true', '--query', 'a']), targets),
		).rejects.toThrow(/冲突/);
		await expect(
			cmdNoteFind(parseArgs(['noteFind', '--moc-depth', '2', '--max-moc-depth', '4', '--in-moc', '谍战']), targets),
		).rejects.toThrow(/冲突/);
		await expect(
			cmdNoteFind(parseArgs(['noteFind', '--tag-mode', 'xor', '--tags', '人物']), targets),
		).rejects.toThrow(/all 或 any/);

		// 标签含顿号与子孙展开
		const tagOut = await captureStdout(() =>
			cmdNoteFind(parseArgs(['noteFind', '--tags', '喜剧、笑点', '--include-children']), targets),
		);
		expect(tagOut).toContain('审讯技巧');

		// `目录.md` 与 `示例.md` 缩写透传至内层 findNotes
		const mocOut = await captureStdout(() =>
			cmdNoteFind(parseArgs(['noteFind', '--in-moc', '谍战.md', '--query', '审讯']), targets),
		);
		expect(mocOut).toContain('审讯技巧');

		const relOut = await captureStdout(() =>
			cmdNoteFind(parseArgs(['noteFind', '--related-to', '傲娇.md']), targets),
		);
		expect(relOut).toContain('审讯技巧');

		// 未建页概念桥梁
		const ghostOut = await captureStdout(() =>
			cmdNoteFind(parseArgs(['noteFind', '--related-to', '未建页概念']), targets),
		);
		expect(ghostOut).toContain('概念桥梁');
		expect(ghostOut).toContain('潜伏');

		// 绝对路径指向未加载第三目录必须报错拦截
		const thirdVault = makeTempDir('bri-third-');
		const outsider = writeFile(thirdVault, 'pages/外来.md', '- 外部笔记\n');
		await expect(
			cmdNoteFind(parseArgs(['noteFind', '--related-to', outsider]), targets),
		).rejects.toThrow(/不在当前目标图谱范围内/);
	});

	it('多图谱：联合搜索合并重排与前缀、同名冲突提示 --graph、跨库拒绝与双库概念桥', async () => {
		const vaultA = makeTempDir('bri-vaultA-');
		const vaultB = makeTempDir('bri-vaultB-');
		buildSampleVaultA(vaultA);
		buildSampleVaultB(vaultB);
		const targets = createNoteGraphTargets([vaultA, vaultB]);

		// 双库 tagList 分组展示
		const tagListOut = await captureStdout(() => cmdTagList(parseArgs(['tagList']), targets));
		expect(tagListOut).toContain(`[${targets[0]!.displayName}]`);
		expect(tagListOut).toContain(`[${targets[1]!.displayName}]`);

		// 双库联合 query 合并重排并带前缀
		const multiQuery = await captureStdout(() =>
			cmdNoteFind(parseArgs(['noteFind', '--query', '欲扬先抑 爽感', '--limit', '1']), targets),
		);
		expect(multiQuery).toContain(`[${targets[1]!.displayName}]`);
		expect(multiQuery).toContain('期待感');

		// 同名实体页冲突显式要求 --graph
		await expect(
			cmdNoteFind(parseArgs(['noteFind', '--related-to', '傲娇']), targets),
		).rejects.toThrow(/--graph/);

		// 显式跨图谱 relatedTo + inMoc 拒绝
		await expect(
			cmdNoteFind(parseArgs(['noteFind', '--related-to', '审讯技巧', '--in-moc', '爽点']), targets),
		).rejects.toThrow(/已拒绝跨图谱查询/);

		// 双库未建页概念桥梁分节返回
		const multiGhost = await captureStdout(() =>
			cmdNoteFind(parseArgs(['noteFind', '--related-to', '未建页概念']), targets),
		);
		expect(multiGhost).toContain(`## [${targets[0]!.displayName}]`);
		expect(multiGhost).toContain(`## [${targets[1]!.displayName}]`);
	});

	it('blockBacklinks：嵌套子块引用直接输出最内层 › 祖先章节路径', async () => {
		const vault = makeTempDir('bri-backlink-path-');
		const uuid = '11111111-2222-4333-8444-555555555555';
		writeFile(vault, 'pages/def.md', `- 目标块\n  id:: ${uuid}\n`);
		writeFile(
			vault,
			'pages/ref.md',
			`- # 71 举例\n\t- ## 71.1 从小流落江湖\n\t\t- ((${uuid}))\n`,
		);
		const cachePath = path.join(vault, '.tmp-cache.json');
		const contexts = loadGraphContexts([vault], {}, cachePath);
		const out = await captureStdout(async () => {
			cmdBlockBacklinks(parseArgs(['blockBacklinks', uuid]), contexts);
		});
		expect(out).toContain('71 举例 › 71.1 从小流落江湖');
	});
});
