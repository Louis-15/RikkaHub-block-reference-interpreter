/**
 * CLI 轻量中文翻译表（仅内联运行时必需文案，避免将整份 VS Code l10n JSON 打进 `bri.js`）。
 *
 * 覆盖范围：
 * - `graphFileRouter.ts` 使用的 7 条路径路由文案；
 * - 跨笔记检索 12 个 core 模块使用的 67 条文案（含 `v0.6.2` `[总入口]` 与 0 条体检项显式展示）；
 * - `cli-note-commands.ts` 多图谱路由 / 冲突报错使用的 4 条文案。
 *
 * 关键适配：所有面向 AI 的引导文案均将 VS Code 桌面端工具名与 camelCase 参数名改译为
 * CLI 的子命令与 `--kebab-case` flag，防止手机端 AI 照着提示传错参数。
 */

import { setTranslator } from './src/core/i18n';

export const CLI_ZH_MESSAGES: Record<string, string> = {
	// ── graphFileRouter.ts（7 条）──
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

	// ── cli-note-commands.ts 多图谱路由（4 条）──
	'No Tine graph is currently indexed.': '当前没有已索引的图谱。',
	'"{0}" matches notes in multiple graphs. Please pass `graphRoot` to disambiguate:\n{1}':
		'「{0}」在多个图谱中都命中了笔记，请传 --graph 消歧：\n{1}',
	'Refused cross-graph query: relatedTo "{0}" belongs to graph "{1}", while inMoc "{2}" is in another graph ({3}).':
		'已拒绝跨图谱查询：--related-to「{0}」属于图谱「{1}」，而 --in-moc「{2}」位于其他图谱（{3}）。',
	'Note or concept bridge "{0}" was not found in any scoped graph.':
		'在目标图谱范围内找不到笔记或概念桥梁「{0}」。',
	'MOC page "{0}" was not found in any scoped graph.':
		'在目标图谱范围内找不到目录页「{0}」。',

	// ── 跨笔记检索 12 个 core 模块（67 条）──
	'(output exceeded the {0} character limit and was truncated)':
		'（输出超过 {0} 字符上限，已截断）',
	'Valid notes: {0}, tagged: {1}.': '有效笔记：{0} 篇，已打标：{1} 篇。',
	'### Tag Outline': '### 标签大纲',
	'(no tags found)': '（未发现标签）',
	'no topic page': '无同名页',
	'placeholder page': '空占位页',
	'... ({0} more tag(s) omitted; increase limit to view all)':
		'…（另有 {0} 个标签未展示；调大 --limit 查看全部）',
	'### Registered MOC Outline (for `inMoc`)': '### 总入口与已登记目录页大纲（供 `--in-moc` 使用）',
	'(no outline-assistant/moc-tree.md configured; pass any note name to `inMoc` for a single-level view)':
		'（尚未配置 outline-assistant/moc-tree.md；可传任意笔记名给 `--in-moc` 做单层查阅）',
	index: '总入口',
	'### Health Check': '### 配置体检',
	'(output exceeded the {0} character limit; try lowering `limit` or specifying `graphRoot`)':
		'（输出超过 {0} 字符上限，已按完整条目收口；可调小 `--limit` 或指定 `--graph`）',
	'Unregistered tags ({0}): {1}': '未登记标签（{0}）：{1}',
	'Unregistered tags: 0': '未登记标签：0',
	'Dangling tags in tag-tree.md ({0}): {1}': 'tag-tree.md 中悬空标签（{0}）：{1}',
	'Notes missing parent tags ({0}): {1}': '只带子不带父（{0} 处）：{1}',
	'Suspected bad separators ({0}): {1} (use full-width comma "，" to separate multiple tags; if it is one valid tag, register it in tag-tree.md to exempt it)':
		'疑似误用分隔符（{0}）：{1}（多标签请用全角 `，` 分隔；若这是单个合法标签，请在 `tag-tree.md` 中登记豁免）',
	'Case mismatches ({0}): {1}': '大小写差异（{0}）：{1}',
	'Tag tree cycles: {0}': '标签树存在环：{0}',
	'Missing index:: page in moc-tree.md: {0}': 'moc-tree.md 的 index:: 页面不存在：{0}',
	'Missing pages in moc-tree.md ({0}): {1}': 'moc-tree.md 中页面不存在（{0}）：{1}',
	'Missing pages in moc-tree.md: 0': 'moc-tree.md 中不存在的目录页：0',
	'MOC tree cycles: {0}': '目录树存在环：{0}',
	'No issues found.': '未发现问题。',
	'(empty MOC)': '（空目录页）',
	'{0} concept link(s)': '{0} 个概念桥梁',
	'{0} note(s)': '{0} 篇',
	MOC: '目录页',
	'same-name topic page': '同名主题页',
	'MOC · {0} entries, pass inMoc: "{1}" for skeleton':
		'目录页 · 含 {0} 条，可传 `--in-moc "{1}"` 看骨架',
	'unregistered, {0} outlinks': '未登记，出链 {0} 篇',
	'concept bridge · {0} ref(s)': '概念桥梁 · {0} 篇引用',
	'tree mount': '目录树挂载',
	'also at {0} other place(s)': '另见 {0} 处',
	'Topic first-block preview: {0}': '主题页首块预览：{0}',
	'Missing terms: {0}': '缺少词：{0}',
	'Please pass at least one filter to #noteFind:': '请至少向 `noteFind` 传入一个筛选条件：',
	'`inMoc` (optionally with `query` / `tags`) — browse or search within a registered MOC.':
		'`--in-moc`（可选叠加 `--query` / `--tags`）— 查看目录骨架或在目录树内分层检索。',
	'`relatedTo` (note name/path or concept bridge) — find linked notes, cross-note block refs, siblings, shared tags & concept bridges.':
		'`--related-to`（笔记名/路径或概念桥梁名）— 查找互链、跨页块引用、同节兄弟、共享标签与共享概念桥。',
	'`tags` (strictly front-matter `tags::`, with `tagMode: "all" | "any"` and `includeChildren`).':
		'`--tags`（严格只查前言区 `tags::`，支持 `--tag-mode all|any` 与 `--include-children`）。',
	'`query` (space-separated short terms, co-occurrence ranked).':
		'`--query`（空格分隔短词，按同区共现排序）。',
	'No matching result.': '未找到匹配结果。',
	'MOC skeleton for "{0}":': '目录页「{0}」骨架：',
	'Concept bridge "[[{0}]]" (no page file yet) is referenced by {1} note(s), showing first {2}:':
		'概念桥梁「[[{0}]]」（未建页）共被 {1} 篇笔记引用，当前显示前 {2} 篇：',
	'Concept bridge "[[{0}]]" (no page file yet) is referenced by {1} note(s):':
		'概念桥梁「[[{0}]]」（未建页）被 {1} 篇笔记引用：',
	'Direct relations to "{0}" inside MOC "{1}": {2}, showing first {3}.':
		'「{0}」在目录页「{1}」内的直接关联共 {2} 篇，当前显示前 {3} 篇。',
	'Direct relations to "{0}" inside MOC "{1}": {2}.':
		'「{0}」在目录页「{1}」内的直接关联：{2} 篇。',
	'Notes related to "{0}": {1}, showing first {2} (increase `limit` or add filters to narrow down).':
		'与「{0}」相关的笔记共 {1} 篇，当前显示前 {2} 篇（可调大 `--limit` 或增加筛选条件）。',
	'Notes related to "{0}": {1}.': '与「{0}」相关的笔记：{1} 篇。',
	'short note · {0} chars': '短页 · {0} 字',
	'Concept bridge ({0}, referenced by {1} note(s)); direct references are ranked first.':
		'概念桥梁（{0}，被 {1} 篇笔记引用）；直接引用它的笔记已置顶。',
	'Belongs to MOC: {0}': '所属领域目录：{0}',
	'This note appears isolated (no links, block refs, MOC siblings, shared tags, or concept bridges). Try `query` instead.':
		'该笔记目前较孤立（无链接、块引用、目录兄弟、共享标签或概念桥），建议改用 `--query` 检索。',
	'Fewer than 3 direct relations found. Skeleton of "{0}" is attached below:':
		'直接关联不足 3 篇，已顺手附上目录页「{0}」的精简骨架：',
	' inside MOC "{0}"': '（目录页「{0}」内）',
	'Found {0} note(s){1}, showing first {2} (increase `limit` or add filters to narrow down).':
		'找到 {0} 篇笔记{1}，当前显示前 {2} 篇（可调大 `--limit` 或增加筛选条件）。',
	'Found {0} note(s){1}.': '找到 {0} 篇笔记{1}。',
	'Note: the starting MOC page "{0}" itself also matches the query in its body.':
		'提示：起点目录页「{0}」自身正文也命中了查询词。',
	'Note: MOC traversal hit the 500-node budget; add more keywords or lower `maxMocDepth`.':
		'提示：目录递归已达 500 节点预算上限；请加词缩圈或调小 `--moc-depth`。',
	'Matching concept bridges:': '命中的概念桥梁：',
	'no page file yet': '未建页',
	'{0} ref(s)': '{0} 篇引用',
	'No exact matches found.': '未找到完全匹配的笔记。',
	'Did you mean tag(s): {0}?': '你是不是想查标签：{0}？',
	'Partial matches (consider splitting Chinese terms with spaces):':
		'仅命中部分词的候选（建议用空格拆短词）：',
	'({0} more note(s) matched only via ancestor MOC name; add keywords to narrow down.)':
		'（另有 {0} 篇仅因祖先目录名继承命中，建议加词缩圈或查看目录骨架。）',
	'(output exceeded the {0} character limit; try lowering `limit` or adding filters)':
		'（输出超过 {0} 字符上限，已按完整条目收口；可调小 `--limit` 或增加筛选条件）',
	'Note: passing only `inMoc` returns skeleton counts (`maxMocDepth` only controls directory recursion, not a full note list). To list notes inside, add `query`/`tags`, use `relatedTo`, or read the MOC page directly.':
		'提示：单传 `--in-moc` 只返回骨架计数（`--moc-depth` 仅控制目录递归深度，不会展开篇目列表）。要列目录内具体笔记请叠加 `--query`/`--tags`、用 `--related-to`，或直接读该目录页。',
};

function interpolate(message: string, args: Array<string | number>): string {
	if (args.length === 0) return message;
	return message.replace(/\{(\d+)\}/g, (placeholder, index: string) => {
		const value = args[Number(index)];
		return value === undefined ? placeholder : String(value);
	});
}

/** 安装 CLI 运行时翻译器；未命中 key 时仍执行占位符插值直通返回。 */
export function installCliTranslator(): void {
	setTranslator((message, ...args) => {
		const template = Object.hasOwn(CLI_ZH_MESSAGES, message)
			? CLI_ZH_MESSAGES[message]!
			: message;
		return interpolate(template, args);
	});
}
