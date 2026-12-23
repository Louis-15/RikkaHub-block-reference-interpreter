/**
 * RikkaHub CLI 多图谱与边界防护单元测试。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installCliTranslator, parseArgs } from '../../cli';
import {
	dedupeUuids,
	loadGraphContexts,
	normalizeUuidInput,
	parseLimit,
	parseNonNegativeNumber,
	parsePositiveInt,
	resolveCachePathForRoot,
	resolveCliGraphRoots,
} from '../../cli-multi';
import { resolveCliFile, resolveScopedContexts } from '../../cli-router';
import {
	assertCachePathWritable,
	ownGet,
	readIndex,
	refreshIndex,
	walkMarkdown,
	writeIndex,
} from '../../index-store';
import { t } from '../core/i18n';
import { isGraphContentFile } from '../core/graphLocator';
import { cmdBlockBacklinks, cmdBlockCheck, cmdBlockFind, cmdBlockNewId, cmdStats } from '../../cli-query-commands';
import { cmdBlockNote, cmdBlockRef } from '../../cli-read-commands';
import { installChineseTranslator } from './i18nStub';

function makeTempDir(prefix: string): string {
	return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeNote(root: string, rel: string, content: string): string {
	const abs = path.join(root, rel);
	fs.mkdirSync(path.dirname(abs), { recursive: true });
	fs.writeFileSync(abs, content, 'utf8');
	return abs;
}

function captureConsole(fn: () => void | Promise<void>): Promise<{ out: string; err: string }> {
	const outLines: string[] = [];
	const errLines: string[] = [];
	const origLog = console.log;
	const origErr = console.error;
	console.log = (...args: unknown[]) => outLines.push(args.map(String).join(' '));
	console.error = (...args: unknown[]) => errLines.push(args.map(String).join(' '));
	return Promise.resolve()
		.then(fn)
		.finally(() => {
			console.log = origLog;
			console.error = origErr;
		})
		.then(() => ({ out: outLines.join('\n'), err: errLines.join('\n') }));
}

describe('CLI 多图谱与边界防护', () => {
	const temps: string[] = [];
	const track = (dir: string): string => {
		temps.push(dir);
		return dir;
	};

	beforeEach(() => {
		installCliTranslator();
	});

	afterEach(() => {
		installChineseTranslator();
		for (const d of temps.splice(0)) {
			fs.rmSync(d, { recursive: true, force: true });
		}
		vi.restoreAllMocks();
	});

	it('parseArgs 正确处理布尔 flag 不吞位置参数、--key=value、重复 --root 与 -- 分隔符', () => {
		const a = parseArgs(['blockNote', '--summary', 'pages/x.md', '--root=/a,b', '--root', '/c']);
		expect(a.cmd).toBe('blockNote');
		expect(a.opts.summary).toBe(true);
		expect(a.positional).toEqual(['pages/x.md']);
		expect(a.roots).toEqual(['/a,b', '/c']);
		expect(a.explicitRootFlag).toBe(true);

		const b = parseArgs(['blockRef', '--limit', '-1', '--', '--not-a-flag']);
		expect(b.opts.limit).toBe('-1');
		expect(b.positional).toEqual(['--not-a-flag']);

		expect(() => parseArgs(['stats', '--graphRoot', '/a'])).toThrow(/--graph/);
		expect(() => parseArgs(['stats', '--unknown'])).toThrow(/未知参数/);
		expect(() => parseArgs(['stats', '--root'])).toThrow(/缺少值/);
		expect(() => parseArgs(['stats', '--root', '--fresh'])).toThrow(/缺少值/);
		expect(() => parseArgs(['stats', '--graph='])).toThrow(/缺少值/);
	});

	it('轻量中文 translator 对未映射 key 仍执行 {0} 占位符插值', () => {
		expect(t('Unmapped {0} and {1}', 'alpha', 42)).toBe('Unmapped alpha and 42');
		expect(
			t(
				'Relative path "{0}" matches files in multiple graphs. Pass an absolute path or specify graphRoot to disambiguate:\n{1}',
				'pages/a.md',
				'  - /a',
			),
		).toContain('--graph');
	});

	it('极值数字参数夹紧与 UUID 规范化（含全角括号与引号去重）', () => {
		expect(parseLimit('-1', 20)).toBe(1);
		expect(parseLimit('999', 20)).toBe(200);
		expect(parseLimit('abc', 20)).toBe(20);
		expect(() => parseNonNegativeNumber('-1', '--depth', 3)).toThrow(/非负数/);
		expect(() => parsePositiveInt('0', '--max', 100)).toThrow(/>= 1/);

		expect(normalizeUuidInput('"（（11111111-1111-4111-8111-111111111112））"')).toBe(
			'11111111-1111-4111-8111-111111111112',
		);
		expect(dedupeUuids(['((AAAA))', '（（aaaa））', "'aaaa'"])).toEqual(['aaaa']);
	});

	it('isGraphContentFile 拦截 Windows 跨盘符路径', () => {
		if (process.platform === 'win32') {
			expect(isGraphContentFile('E:\\other\\pages\\a.md', 'D:\\vault')).toBe(false);
		}
		const dir = track(makeTempDir('bri-loc-'));
		expect(isGraphContentFile(path.join(dir, 'pages', 'a.md'), dir)).toBe(true);
		expect(isGraphContentFile(path.join(dir, 'other', 'a.md'), dir)).toBe(false);
	});

	it('resolveCliGraphRoots 处理优先级、空值过滤、文件误当根与退化单图谱 skippedRoots', () => {
		const base = track(makeTempDir('bri-roots-'));
		const vaultA = path.join(base, 'vault,a');
		const vaultB = path.join(base, 'vaultB');
		const filePath = writeNote(vaultA, 'pages/only.md', '- hello\n');
		fs.mkdirSync(path.join(vaultB, 'pages'), { recursive: true });

		// 环境变量全空/全分隔符时回退 cwd
		const fallback = resolveCliGraphRoots(
			{ roots: [], rootsList: [], explicitRootFlag: false },
			{ BRI_ROOT: '   ', BRI_ROOTS: ',,, ;;' },
			vaultA,
		);
		expect(fallback.roots).toEqual([path.resolve(vaultA)]);

		// 显式重复 --root（含逗号目录名）优先于环境变量
		const explicit = resolveCliGraphRoots(
			{ roots: [vaultA, path.join(base, 'missing'), filePath], rootsList: [], explicitRootFlag: true },
			{ BRI_ROOTS: vaultB },
			base,
		);
		expect(explicit.roots).toEqual([path.resolve(vaultA)]);
		expect(explicit.skippedRoots).toHaveLength(2);
		expect(explicit.skippedRoots[1]?.reason).toContain('不是目录');

		// 全部失效时报错
		expect(() =>
			resolveCliGraphRoots(
				{ roots: [path.join(base, 'nope')], rootsList: [], explicitRootFlag: true },
				{},
				base,
			),
		).toThrow(/没有可用的图谱根目录/);
	});

	it('symlink/junction 别名路径去重，且绝对 --file 可正确归属到原图谱', () => {
		const base = track(makeTempDir('bri-link-'));
		const realVault = path.join(base, 'real-vault');
		writeNote(realVault, 'pages/a.md', '- 标题\n  id:: 11111111-1111-4111-8111-111111111111\n');
		const aliasVault = path.join(base, 'alias-vault');
		const linkType = process.platform === 'win32' ? 'junction' : 'dir';
		fs.symlinkSync(realVault, aliasVault, linkType);

		const resolved = resolveCliGraphRoots(
			{ roots: [realVault, aliasVault], rootsList: [], explicitRootFlag: true },
			{},
			base,
		);
		expect(resolved.roots).toHaveLength(1);

		const cacheDir = path.join(base, 'cache.json');
		const ctxs = loadGraphContexts(resolved.roots, {}, cacheDir);
		const fileRes = resolveCliFile(ctxs, path.join(aliasVault, 'pages', 'a.md'), undefined, {});
		expect(fileRes.rel).toBe('pages/a.md');
		expect(fileRes.ctx.root).toBe(path.resolve(realVault));
	});

	it('独立缓存路径派生、--cache 目录拦截、损坏重建与 Object.hasOwn 原型安全', () => {
		const base = track(makeTempDir('bri-cache-'));
		const vault = path.join(base, 'v');
		writeNote(vault, 'pages/a.md', '- 测试块\n  id:: 11111111-1111-4111-8111-111111111111\n');

		// 单图谱显式 --cache 保持原路径
		const singleCache = path.join(base, 'single.json');
		expect(resolveCachePathForRoot(vault, 1, singleCache)).toBe(path.resolve(singleCache));

		// 多图谱派生带 hash 后缀
		const multiCache = resolveCachePathForRoot(vault, 2, singleCache);
		expect(multiCache).not.toBe(path.resolve(singleCache));
		expect(multiCache).toMatch(/single-[0-9a-f]{12}\.json$/);

		// --cache 指向目录时报错
		expect(() => assertCachePathWritable(base)).toThrow(/指向目录/);

		// 损坏缓存（缺 files/ids 等字段）必须返回 null 触发重建
		fs.writeFileSync(singleCache, JSON.stringify({ version: 2, root: vault }), 'utf8');
		expect(readIndex(singleCache)).toBeNull();

		// 原型键安全
		const res = refreshIndex(vault, null, { force: true });
		writeIndex(singleCache, res.index);
		expect(ownGet(res.index.ids, 'toString')).toBeUndefined();
		expect(ownGet(res.index.files, 'constructor')).toBeUndefined();
	});

	it('嵌套图谱防护：父目录回退扫描时排除已作为独立图谱的子目录', () => {
		const base = track(makeTempDir('bri-nested-'));
		const sub = path.join(base, 'sub-novel');
		writeNote(base, 'root-note.md', '- 父库笔记\n');
		writeNote(sub, 'pages/ch1.md', '- 子库章节\n');

		const parentFiles = walkMarkdown(base, { excludeRoots: [sub] }).map((e) => e.rel);
		expect(parentFiles).toContain('root-note.md');
		expect(parentFiles.some((f) => f.includes('sub-novel'))).toBe(false);
	});

	it('多图谱端到端：全局排序、同名消歧、单次刷新、未加载绝对路径拒绝与跨库提示', async () => {
		const base = track(makeTempDir('bri-e2e-'));
		const theory = path.join(base, 'theory');
		const novel = path.join(base, 'novel');
		const third = path.join(base, 'third');
		const sharedUuid = '99999999-9999-4999-8999-999999999999';
		const theoryUuid = '11111111-1111-4111-8111-111111111112';

		writeNote(
			theory,
			'pages/大纲.md',
			`- 理论大纲\n  - 关键词部分命中 杂项\n    id:: ${theoryUuid}\n  - 共享块（理论版）\n    id:: ${sharedUuid}\n    - 理论内容\n`,
		);
		writeNote(
			novel,
			'pages/大纲.md',
			`- 小说大纲\n  - 精确匹配词\n  - 误引 ((${theoryUuid}))\n  - 共享块（小说版）\n    id:: ${sharedUuid}\n    - 小说内容\n`,
		);
		const thirdFile = writeNote(third, 'pages/ext.md', '- 外部库\n');
		// 非索引目录文件：不应无限刷新
		writeNote(novel, 'drafts/temp.md', '- 草稿\n');

		const cacheFile = path.join(base, 'idx.json');
		const ctxs = loadGraphContexts([theory, novel], { fresh: true }, cacheFile);

		// 1. 拒绝未加载第三目录的绝对路径
		expect(() => resolveCliFile(ctxs, thirdFile, undefined, {})).toThrow(/不在任何已加载的图谱根目录内/);

		// 2. 非索引目录文件只刷新 1 次后报错
		expect(() => resolveCliFile(ctxs, 'drafts/temp.md', 'novel', {})).toThrow(/索引范围内/);

		// 3. 退化为单图谱时 stats 仍返回 skippedRoots
		const statsOut = await captureConsole(() =>
			cmdStats([ctxs[0]!], [{ root: path.join(base, 'bad'), reason: '目录不存在' }]),
		);
		expect(JSON.parse(statsOut.out).skippedRoots).toHaveLength(1);

		// 4. 新建文件不传 --fresh 也能通过 resolveCliFile 自动刷新 1 次命中
		writeNote(novel, 'pages/fresh-note.md', '- 新建\n');
		const freshResolved = resolveCliFile(ctxs, 'fresh-note.md', 'novel', {});
		expect(freshResolved.rel).toBe('pages/fresh-note.md');

		// 5. blockFind 全局按分数排序（novel 的精确匹配应排在 theory 前面）
		const findOut = await captureConsole(() =>
			cmdBlockFind(
				{ cmd: 'blockFind', positional: [], opts: { query: '精确匹配词', limit: '1' }, roots: [], rootsList: [], explicitRootFlag: false },
				ctxs,
			),
		);
		expect(findOut.out).toContain('[novel]');

		// 6. 同 UUID 多库命中共享 --max 预算，不打印空标题
		const refOut = await captureConsole(() =>
			cmdBlockRef(
				{ cmd: 'blockRef', positional: [sharedUuid], opts: { max: '50' }, roots: [], rootsList: [], explicitRootFlag: false },
				ctxs,
			),
		);
		expect(refOut.out).toContain('**[theory]**');
		expect(refOut.out).not.toMatch(/\*\*\[novel\]\*\*\s*$/);

		// 7. blockRef --graph 限定未命中但存在于他库时给提示
		const scopedRef = await captureConsole(() =>
			cmdBlockRef(
				{ cmd: 'blockRef', positional: [theoryUuid], opts: { graph: 'novel' }, roots: [], rootsList: [], explicitRootFlag: false },
				ctxs,
			),
		);
		expect(scopedRef.out).toContain('theory');
		expect(scopedRef.out).toContain('跨图谱不渲染');

		// 8. blockNote --summary 保持行首 `- 第 ` 并附行尾跨库提示
		const summaryOut = await captureConsole(() =>
			cmdBlockNote(
				{ cmd: 'blockNote', positional: ['pages/大纲.md'], opts: { graph: 'novel', summary: true }, roots: [], rootsList: [], explicitRootFlag: false },
				ctxs,
			),
		);
		expect(summaryOut.out).toMatch(/^- 第 3 行 /m);
		expect(summaryOut.out).toContain('存在于图谱 theory');

		// 9. blockBacklinks 同时列出定义库和误引库
		const backOut = await captureConsole(() =>
			cmdBlockBacklinks(
				{ cmd: 'blockBacklinks', positional: [theoryUuid], opts: {}, roots: [], rootsList: [], explicitRootFlag: false },
				ctxs,
			),
		);
		expect(backOut.out).toContain('[theory]');
		expect(backOut.out).toContain('[novel]');

		// 10. blockCheck 返回 1-based lineNumber 的 crossGraphHints
		const checkOut = await captureConsole(() =>
			cmdBlockCheck(
				{ cmd: 'blockCheck', positional: ['pages/大纲.md'], opts: { graph: 'novel' }, roots: [], rootsList: [], explicitRootFlag: false },
				ctxs,
			),
		);
		const checkJson = JSON.parse(checkOut.out);
		expect(checkJson.file).toBe('pages/大纲.md');
		expect(checkJson.crossGraphHints).toEqual([
			{ uuid: theoryUuid, lineNumber: 3, foundInGraphs: ['theory'] },
		]);

		// 11. blockNewId 批量生成无重复
		const newIdOut = await captureConsole(() =>
			cmdBlockNewId(
				{ cmd: 'blockNewId', positional: [], opts: { count: '5' }, roots: [], rootsList: [], explicitRootFlag: false },
				ctxs,
			),
		);
		const uuids = [...newIdOut.out.matchAll(/^uuid: (.+)$/gm)].map((m) => m[1]);
		expect(uuids).toHaveLength(5);
		expect(new Set(uuids).size).toBe(5);

		// 12. 同名图谱文件夹下 --graph 传歧义名报错
		const dupA = path.join(base, 'a', 'notes');
		const dupB = path.join(base, 'b', 'notes');
		fs.mkdirSync(path.join(dupA, 'pages'), { recursive: true });
		fs.mkdirSync(path.join(dupB, 'pages'), { recursive: true });
		const dupCtxs = loadGraphContexts([dupA, dupB], {}, path.join(base, 'dup.json'));
		expect(() => resolveScopedContexts(dupCtxs, 'notes')).toThrow(/存在歧义/);
		expect(resolveScopedContexts(dupCtxs, 'a/notes')).toHaveLength(1);
	});

	it('blockRef 一老一新 UUID 触发 --fresh、--start > --end 报错、目录路径被 isFile 拦截', async () => {
		const base = track(makeTempDir('bri-edge-'));
		const vault = path.join(base, 'vault');
		const oldId = '11111111-1111-4111-8111-111111111111';
		const newId = '22222222-2222-4222-8222-222222222222';
		writeNote(vault, 'Pages/alpha.md', `- 旧块\n  id:: ${oldId}\n`);
		const cacheFile = path.join(base, 'edge.json');
		const ctxs = loadGraphContexts([vault], { fresh: true }, cacheFile);

		// 目录路径必须被拦截，不得报 EISDIR
		expect(() => resolveCliFile(ctxs, 'Pages', undefined, {})).toThrow();
		// 实际大小写目录缩写可正常解析
		expect(resolveCliFile(ctxs, 'alpha.md', undefined, {}).rel).toBe('Pages/alpha.md');

		// 写入新块但 TTL 仍有效（不传 --fresh）
		writeNote(vault, 'Pages/beta.md', `- 新块\n  id:: ${newId}\n`);
		const out = await captureConsole(() =>
			cmdBlockRef(
				{
					cmd: 'blockRef',
					positional: [oldId, newId],
					opts: {},
					roots: [],
					rootsList: [],
					explicitRootFlag: false,
				},
				ctxs,
			),
		);
		expect(out.out).toContain('旧块');
		expect(out.out).toContain('新块');

		// --start > --end 必须报错
		await expect(
			captureConsole(() =>
				cmdBlockRef(
					{
						cmd: 'blockRef',
						positional: [],
						opts: { file: 'Pages/alpha.md', start: '5', end: '2' },
						roots: [],
						rootsList: [],
						explicitRootFlag: false,
					},
					ctxs,
				),
			),
		).rejects.toThrow(/不能小于/);

		// 负 --limit 夹紧到 1 而非 slice(0, -1)
		const negLimitOut = await captureConsole(() =>
			cmdBlockFind(
				{
					cmd: 'blockFind',
					positional: [],
					opts: { query: '块', limit: '-1' },
					roots: [],
					rootsList: [],
					explicitRootFlag: false,
				},
				ctxs,
			),
		);
		expect(negLimitOut.out.split('\n').filter(Boolean)).toHaveLength(1);
	});

	it('缓存超过 TTL 且文件无变更时，校验后必须写回 builtAt 以恢复下次 TTL 命中', () => {
		const base = track(makeTempDir('bri-ttl-'));
		const vault = path.join(base, 'vault');
		writeNote(vault, 'pages/a.md', '- 标题\n  id:: 11111111-1111-4111-8111-111111111111\n');
		const cacheFile = path.join(base, 'ttl.json');

		// 1. 首次建索引
		const first = loadGraphContexts([vault], {}, cacheFile);
		expect(first[0]?.note).toContain('索引已重建');

		// 2. 人为把磁盘缓存 builtAt 改到 60 秒前（模拟 TTL 过期）
		const stale = readIndex(cacheFile)!;
		stale.builtAt = Date.now() - 60_000;
		writeIndex(cacheFile, stale);

		// 3. 第二次调用：应校验无变更并写回新的 builtAt
		const second = loadGraphContexts([vault], { ttl: '30' }, cacheFile);
		expect(second[0]?.note).toContain('索引已校验');

		// 4. 第三次紧接着调用：必须直接命中缓存
		const third = loadGraphContexts([vault], { ttl: '30' }, cacheFile);
		expect(third[0]?.note).toBe('索引命中缓存');
	});
});
