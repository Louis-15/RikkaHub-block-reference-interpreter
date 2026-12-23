# RikkaHub 版多图谱索引改造计划

> **状态**：规划已完成**三轮深度审计**（常规检查 + 漏洞核查 + 极端边界压力审查，累计补齐 31 处细节与隐患），待确认开始实施（尚未修改任何源码）。
>
> **目标仓库**：`d:\Projects\Block-Reference-Interpreter\RikkaHub-block-reference-interpreter`（基线 `0.5.7`）
>
> **参考实现**：`VS-Code-block-reference-Interpreter`（多图谱核心纯逻辑可复用，但严禁照搬 VS Code 扩展架构）
>
> **Git 提示**：本仓 `.gitignore` 未忽略 `docs/`，后续提交时按需决定是否将本计划一并入库。

---

## 一、背景与设计原则

RikkaHub 手机端运行的是无状态一次性 Node CLI（`bri.js`）+ Skill，与 VS Code / Antigravity 常驻扩展有本质区别。本次改造将单图谱索引升级为**多图谱并行管理**，同时遵守以下原则：

1. **100% 向后兼容单图谱**：只传单个 `--root`（或只设 `BRI_ROOT`）时，现有命令、参数、输出格式与 `--cache` 单文件行为完全不变。
2. **严禁覆盖本地私有改动**：
   - 保留 `bri-src/src/core/blockLine.ts` 中 `splitLines` 去除末尾空串的修复（对应 `AGENTS.md` §8.3 与 `blockParser.test.ts`）。
   - 保留 `bri-src/index-store.ts` 中 `walkMarkdown`（大小写不敏感扫描 `pages/` + `journals/`、排除 `assets/`）与 `NOTE_DIR_NAMES` / `SKIP_DIRS`。
3. **跨图谱隔离硬规则**（与 VS Code / Antigravity 版一致）：
   - Tine / Logseq 原生不支持跨图谱渲染 `((uuid))`。
   - 展开、按行精读、摘要、目录、审计严格按**文件所属图谱**隔离。
   - 缺失 UUID 若存在于其他已加载图谱，仅附加文字提示，**绝不跨库渲染**。
   - `blockNewId` 必须跨**全部已加载图谱**的 `index.ids` 联合查重。
4. **先拆分再加功能（遵守 400/600 行红线）**：
   - 当前 `bri-src/cli.ts` 已有 **682 行**（超过 600 行红线），不得继续向其中堆积代码，必须先按职责拆分。
5. **Skill 目录纯净**：
   - `Skills/RikkaHub-block-reference-interpreter/` 只允许保留 `SKILL.md`、`references/grammar.md`、`scripts/bri.js` 三个运行时文件。
   - 本计划文档放在仓库根目录的 `docs/multi-graph-plan.md`（不进 `Skills/`，不进 `/skills/`）。
   - **严禁手改 `bri.js`**，所有改动必须落在 `bri-src/` 后用 `esbuild` 重新构建。

---

## 二、已确认的关键决策

### 2.1 CLI 多图谱根目录与选择器接口

| 参数 / 环境变量 | 语义 | 说明 |
|---|---|---|
| `--root <目录>` | 单个或多个图谱根目录 | 兼容单值；**支持重复传入**：`--root /a --root /b` |
| `--roots <列表>` | 多个图谱根目录 | 支持逗号 `,`、分号 `;` 分隔（避免与 Windows 盘符 `:` 冲突） |
| `BRI_ROOT` | 单图谱环境变量 | 向后兼容 |
| `BRI_ROOTS` | 多图谱环境变量 | 同 `--roots`，支持 `,`、`;` 或换行分隔 |
| `--graph <名称或路径>` | 单次操作限定 / 消歧 | 接受图谱根路径、唯一展示名或唯一目录名（等价于 VS Code 版工具参数 `graphRoot`） |

**合并、过滤与去重策略**：
1. 收集来源：`--roots`、`--root`（多次）、环境变量 `BRI_ROOTS`、环境变量 `BRI_ROOT`。
2. 优先级与回退：
   - 先过滤空白条目（避免 `BRI_ROOT=""` 被误判为已设置）。
   - 若命令行显式传入了 `--root` 或 `--roots` → 使用命令行收集并去重后的列表（不被环境变量意外混入）；
   - 否则若环境变量 `BRI_ROOTS` / `BRI_ROOT` 过滤后非空 → 使用环境变量收集并去重后的列表；
   - 否则回退到 `[process.cwd()]`（保持原有缺省行为）。
3. **解析参数防吃位、防误写坑**：
   - 原 `cli.ts` 的 `parseArgs` 只要下一个参数不以 `--` 开头就会被当成当前 `--flag` 的值（例如 `--summary pages/x.md` 会把 `pages/x.md` 吞掉导致 `positional` 为空）。
   - 改造时把已知布尔 flag（`--summary`、`--headings`、`--outline`、`--compact`、`--fresh`、`--rebuild`、`--verbose`）显式声明，不再吞后面的位置参数；并把 `--root` / `--roots` 单独收集为数组（不要塞进单值 `opts` 导致 `str(opts.root)` 静默返回 `undefined`）。
   - **支持 `--key=value` 等号写法**（例如 `--root=/a/b`、`--graph=novel`）；若 `--root` / `--roots` / `--graph` 后面紧跟另一个 `--flag` 或结尾缺值，直接报错退出（绝不静默回退到 `cwd`）。
   - **显式拦截未知 `--flag`**：尤其是从 VS Code 版带过来的高概率误用（例如 `--graphRoot`），必须直接报错并提示「请改用 `--graph`」，防止未知参数被悄悄忽略后全库乱跑。
   - 支持 `--` 分隔符，其后参数一律按位置参数处理。
   - 文档注明：若某个文件夹名本身包含逗号 `,` 或分号 `;`，请改用重复 `--root` 传入，不要用 `--roots`。
4. **软链接 / 别名路径去重与归属一致（手机端关键坑）**：
   - Android / proot 里 `/sdcard/笔记` 和 `/storage/emulated/0/笔记` 常指向同一个真实目录，仅做字符串归一化会把**同一个笔记库误判成两个图谱**（导致双倍结果、双份缓存、同名冲突）。
   - 因此去重 key 必须先尝试 `fs.realpathSync`（失败时回退 `path.resolve`），再经 `normalizeGraphKey` 归一化；展示与读取仍保留用户传入的原始可读路径。
   - **不仅 `--root` 要做 `realpath`，传给命令的绝对文件路径 `filePath` 也要同步做 `realpath`（文件不存在时回退对父目录做 `realpath`）再做归属判定**，否则 `BRI_ROOTS` 用 `/storage/emulated/0/vaultA` 而 `--file` 传 `/sdcard/vaultA/pages/x.md` 会被误判成「不在指定图谱根目录内」。
5. **失效显式根目录不能静默吞掉**：
   - 明显不存在（或非目录）的显式根目录，除向 `stderr` 打印警告外，还应在 `stats` / `index` 的 JSON 中返回 `skippedRoots: string[]`（有失效项时才附带），并在多图谱文本命令的开头/末尾提示，防止 AI 只读 `stdout` 而以为那个库是空的。
   - 明确校验 `fs.statSync(r).isDirectory()`：若把单个 `.md` 文件误当 `--root` 传入，归入 `skippedRoots` 并给出明确提示，不当作「0 文件空图谱」。
   - 若 `BRI_ROOTS` 全是分隔符/空白（如 `",,, ;;"`），过滤为空后按「未设置环境变量」回退 `cwd`（不误报全部失效）。
   - **即使多个 `--root` 中其余失效导致退化成 1 个有效图谱（`isMultiGraph === false`）**，`skippedRoots` 仍必须照常在 `stats` / `index` JSON 与文本命令 `stderr` 中显式报告，绝不因为只剩一个库就隐藏。
   - **嵌套图谱根防护**：若同时传入父子目录作为两个图谱（例如 `/vaults` 与 `/vaults/sub-novel`），而父目录没有 `pages/`/`journals/` 触发了回退全盘扫描，需向 `walkMarkdown` 传入 `excludeRoots` 跳过子图谱目录（避免同一文件在两库各算一遍）。
   - 若最终可用根目录数为 0，直接报错退出（绝不静默空跑）。
6. 同名图谱文件夹（例如 `/a/notes` 与 `/b/notes`）通过 `buildGraphDisplayNameMap` 自动附带父目录消歧（如 `a/notes`、`b/notes`）。
7. **禁止重复 `--root` 误指向 `pages/` 子目录的提醒**：在 `stats` / 警告里若检测到某根目录名恰好是 `pages` / `journals` 且其父目录含 `logseq/` 或另一个正文目录，可给出温和提醒（不擅自替用户改根目录，避免误判非标准布局）。

### 2.2 独立缓存文件布局

**保持 `INDEX_VERSION = 2` 不变**，不改变单个缓存 JSON 的内部结构：

| 场景 | 缓存文件路径 |
|---|---|
| 单图谱 + 显式 `--cache <file>` | 直接读写 `<file>`（100% 兼容旧脚本与 `AGENTS.md` §9.1 测试） |
| 多图谱 + 显式 `--cache <file>` | 通过 `path.parse` 派生 `<dir>/<name>-<hash><ext>`（若无后缀则 `<dir>/<name>-<hash>.json`），每图谱独立文件互不覆盖 |
| 默认（未传 `--cache`，**含单图谱**） | `~/.cache/bri/graphs/<hash>.json`（`<hash>` 为 `realpath` + `normalizeGraphKey` 后的 sha256 前 12 位） |

**同步加固 `index-store.ts`（缓存键、损坏校验、原语安全与清理）**：
- 原 `refreshIndex` 使用 `prev.root === root` 做精确字符串比较；Windows 上 `D:\vault` 与 `d:/vault`、或手机上 `/sdcard/vault` 与 `/storage/emulated/0/vault` 会落到同一 `<hash>.json` 却因字符串不同反复全量重建。
- 改为统一基于 `canonicalRootKey`（`realpath` + `normalizeGraphKey`）比较缓存归属；`IndexFile` 可选记录 `canonicalRoot?: string`（**保持 `INDEX_VERSION = 2` 不变**，旧缓存缺该字段时回退对 `prev.root` 实时算 `canonicalRootKey`）。
- **损坏缓存完整校验**：原 `readIndex` 只验了 `version` 与 `root`，若缓存缺 `files`/`ids`/`refs`/`byFile` 或字段非普通对象，后续会直接抛 `TypeError` 崩溃而非自动重建。补齐结构校验，损坏一律返回 `null` 触发重建。
- **原型链键名安全**：查询 `index.files`、`index.ids`、`index.refs` 一律使用 `Object.hasOwn`（Node 18+ 原生支持），防止误传 `toString` / `constructor` / `__proto__` 时命中原型方法。
- **目录误当 `--cache` 与异常清理**：若显式 `--cache` 已存在且是目录，直接报错提示传文件路径；`writeIndex` 写入/重命名失败时顺手清理 `.tmp.<pid>` 残留文件；`os.homedir()` 异常或为空时回退 `os.tmpdir()`。
- **`walkMarkdown` 边界**：`SKIP_DIRS` 比对改为 `.toLowerCase()`（兼容大写 `Logseq/`、`Assets/`）；不支持跟踪符号链接子目录（注释说明防环）；可选支持 `excludeRoots` 防嵌套图谱双算。
- `index` / `stats` 的 JSON 输出中 `cache` 字段明确打印实际读写的缓存文件（单图谱）或缓存文件列表（多图谱），避免清理时找错文件。

> **为什么单图谱默认也统一迁到 `graphs/<hash>.json`**：用户今天单库跑 A，明天单库跑 B，或后天同时传 A+B，如果单库还挤在同一个 `index.json`，A 和 B 仍会互相清空覆盖。统一按图谱分文件后，任意单/多组合切换都直接复用缓存。
>
> **旧缓存迁移提示**：默认路径从 `~/.cache/bri/index.json` 迁到 `~/.cache/bri/graphs/<hash>.json` 后，首次运行会在每个图谱上自动重建一次（手机端通常 < 1s）；旧的 `~/.cache/bri/index.json` 不再读取，可按需手动删除。

---

## 三、架构与文件拆分方案

### 3.1 与 VS Code 版的边界对照

| VS Code 版模块 | RikkaHub 版处理方式 | 原因 |
|---|---|---|
| `src/core/multiGraph.ts` | **移植**到 `bri-src/src/core/multiGraph.ts` | 零 `vscode` 依赖，纯路径归一化 / 归属 / 防穿越 / 消歧 |
| `src/core/graphFileRouter.ts` | **移植**到 `bri-src/src/core/graphFileRouter.ts` | 零 `vscode` 依赖，统一路由与 `--graph` 选择器 |
| `src/core/graphLocator.ts` | **局部加固** `isGraphContentFile` | 补 `path.isAbsolute(relative)` 拦截 Windows 跨盘符路径 |
| `src/vscode/graphRegistry.ts` | **不移植** | CLI 无常驻进程、无全局监听与重建队列竞态 |
| `src/vscode/graphRootResolver.ts` | **不移植** | CLI 无 `workspaceFolders` 与 VS Code 设置项 |
| `src/vscode/l10nSetup.ts` | **不移植** | 改在 `cli.ts` 注入仅含路由 7 条 key 的轻量中文映射表 |
| `src/core/blockLine.ts` | **严禁覆盖** | 保留 RikkaHub 本地 `splitLines` 末尾空串修复 |

### 3.2 `bri-src/cli.ts`（现 682 行）拆分计划

打包入口仍为 `cli.ts`，`esbuild` 产出单一 CommonJS 文件 `Skills/RikkaHub-block-reference-interpreter/scripts/bri.js`：

| 文件 | 目标行数 | 职责 |
|---|---|---|
| `bri-src/cli.ts` | ~200 行 | `parseArgs`（含已知布尔 flag 表与重复 `--root`）、`installCliTranslator`（注入轻量中文路由文案）、`printHelp`、`main()` 分发 |
| `bri-src/cli-multi.ts` | ~240 行 | 多图谱上下文 `GraphContext`、根目录收集与 `realpath` 去重、独立缓存路径计算、兼容 `NOTE_DIR_NAMES` 与新鲜度回退的文件路由适配、跨库 UUID 查询与去重提示、显示名格式化、歧义 vs 未加载区分 |
| `bri-src/cli-read-commands.ts` | ~260 行 | `cmdBlockRef`、`cmdBlockNote`（读块、按行精读、整篇展开、摘要） |
| `bri-src/cli-query-commands.ts` | ~280 行 | `cmdIndex`、`cmdStats`、`cmdBlockBacklinks`、`cmdBlockFind`、`cmdBlockCheck`、`cmdBlockNewId` |

> **为什么直接拆成两个命令文件**：原 `cli.ts` 的 8 个命令实现本身已有约 450 行，加上多图谱分组、全局排序、预算控制与跨库提示后，若合在单个 `cli-commands.ts` 里必然突破 400 行警戒线。一开始就按「读内容」与「索引/检索/审计/生成」拆分，免得写到一半返工。

### 3.3 轻量中文翻译映射与 CLI 文案适配（避免报错变英文或误导 AI）

`bri-src/src/core/i18n.ts` 默认是英文直通。保持 `graphFileRouter.ts` 与 VS Code 版同源不改，在 `cli.ts` 启动时调用 `setTranslator` 注入仅包含 `graphFileRouter.ts` 用到的 **7 条**英文 key 的中文映射（不引入 20KB 的 VS Code `l10n` JSON）：

1. `(not detected)`
2. `Graph root "{0}" is not loaded. Currently indexed graph roots:\n  - {1}`
3. `Path "{0}" is outside the specified graph root "{1}".`
4. `Cannot read file: {0}\nCheck that the path is correct. Currently indexed graph roots:\n  - {1}`
5. `Cannot read file: {0}\nCheck that the path is correct. The graph root is: {1}`
6. `Relative path "{0}" matches files in multiple graphs. Pass an absolute path or specify graphRoot to disambiguate:\n{1}`
7. `Cannot find "{0}" in any indexed graph. Check the path or pass an absolute path. Currently indexed graph roots:\n  - {1}`

**三个必须守住的细节**：
- **第 6 条的中文译文必须把 `graphRoot` 改译为 `--graph`**：RikkaHub CLI 的限定参数叫 `--graph`，照搬 VS Code 版的 `graphRoot` 会让手机端 AI 传错参数名。
- **同步更新 `bri-src/l10n/bundle.l10n.zh-cn.json`**：`vitest.setup.ts` 注入的是这个 JSON 文件，缺少这 7 条 key 会导致移植后的 `graphFileRouter.test.ts` 直接断言失败（输出英文）。`cli.ts` 的轻量映射表只内联这 7 条文案（与 `bundle.l10n.zh-cn.json` 保持一致），不把整份 20KB JSON 打包进 `bri.js`。
- **未映射的 key 必须继续做 `{0}` 占位符插值后直通返回**（绝不能返回 `undefined` 或留下原始 `{0}`），保证 `resolveBlock`、`auditReferences` 等未翻译核心文案与改造前完全一致。
- 若 `--graph <name>` 匹配到**多个**图谱（例如 Linux 下同时存在 `Notes` 与 `notes`，或两个同名文件夹用户只传了 basename），在 `cli-multi.ts` 里应显式提示「`--graph` 名称存在歧义，匹配到以下多个图谱」，而不是笼统报「未加载」。

### 3.4 补齐 `cli*.ts` 与 `index-store.ts` 的类型检查盲区

**重要漏洞修正**：当前 `bri-src/tsconfig.json` 配置的是 `"rootDir": "src"`、`"include": ["src/**/*.ts"]`，**`npm run typecheck` 根本没有检查 `cli.ts`、`cli-multi.ts`、`cli-*-commands.ts` 和 `index-store.ts`！**

应对方式：不破坏上游 `tsconfig.json`，新增 `bri-src/tsconfig.cli.json`（覆盖 `cli.ts`、`cli-multi.ts`、`cli-read-commands.ts`、`cli-query-commands.ts`、`index-store.ts` 与 `src/core/**/*.ts`），并在验收时同时运行：
- `npm run typecheck`（校验 `src/`）
- `npx tsc -p tsconfig.cli.json --noEmit`（校验 CLI 全链路）

---

## 四、各 CLI 命令多图谱行为矩阵

| 命令 | 单图谱 | 多图谱 |
|---|---|---|
| `index` | 保持原 JSON 输出不变（有 `skippedRoots` 时附带） | 逐图谱强制重建，输出汇总（`totalFiles`/`totalIds`/`totalRefs`/`totalIndexKB`）+ `graphs: [...]` 明细（及可选 `skippedRoots`） |
| `stats` | 保持原 JSON 输出不变（有 `skippedRoots` 时附带） | 输出汇总统计 + `graphs: [...]`（含 `displayName`、`root`、`cache`、`files`、`blocksWithId`、`duplicateIds`、`danglingRefs`、`indexKB`、`note`；及可选 `skippedRoots`） |
| `blockFind --query`（无 `--file`） | 保持原格式（夹紧 `--limit` 到 `[1, 200]`） | 联合搜索全部已加载图谱（若传 `--graph` 则限定）；每个图谱先取候选，**合并后按 `score` 降序 → 图谱名 → 路径 → 行号全局排序再 `slice(0, limit)`**（**`limit` 必须先夹紧到 `[1, 200]`**，严禁让负值触发 JS `slice(0, -1)` 错乱！避免前一个库的低分结果把后一个库的精确匹配挤掉）；每条带 `[图谱名]` 前缀 |
| `blockFind --file / --outline / --headings` | 保持原格式（顺手修正原 `--file` 未命中文件静默返回空结果的漏洞） | 走多图谱路由适配；支持省略 `pages/` 或 `journals/` 前缀；同名相对路径（含同图谱内多处 `endsWith` 重名）未消除歧义时报错列出候选 |
| `blockRef <uuid...>` | 保持原格式（对输入 UUID 去重、剥离全角 `（（...））` 与外层引号；若传 `--graph` 未命中仍检查他库并提示） | 遍历全部图谱查找（若传 `--graph` 则限定）；多库命中同一 UUID 时**全部列出并注明来源图谱 `[图谱名]`**，且**共享/递减 `--max` 总预算**（**`remainingBudget <= 0` 时立刻停止，绝不打印空的 `**[图谱名]**` 标题**）防止撑爆上下文；**只要有任意一个请求的 UUID 在全部目标图谱中都未命中**（不是全部 UUID 都未命中！），就对目标图谱触发一次 `--fresh` 复查；若受 `--graph` 限定而未命中且存在于他库，附加跨库提示 |
| `blockRef --file --start/--end` | 保持原格式（提前拦截 `--start < 1`、`--end < --start`） | 定位唯一所属图谱 + 文件，**仅在该图谱内**展开引用；缺失 UUID 若在其他库 `index.ids` 中存在，**在末尾去重汇总**附加跨库提示（不占正文预算、不重复刷屏、不渲染） |
| `blockNote`（含 `--summary`） | 保持原格式 | 定位唯一所属图谱 + 文件，**仅在该图谱内**展开/摘要；`--summary` **行尾**附带 `（注：存在于图谱 X，跨图谱不渲染）`（**保持行首 `- 第 ` 不变**，否则截断计数 `startsWith('- 第 ')` 会归零！），完整展开模式在末尾去重汇总提示（不渲染） |
| `blockBacklinks <uuid>` | 保持原格式（顺手补空 UUID 校验） | 联合查询全部图谱（若传 `--graph` 则限定）；多图谱**输出有定义或有引用的图谱**（即便某库 0 引用但有定义、或 0 定义但有引用也要列出，方便一眼揪出跨库错引），带 `## [图谱名]` 分组并标注定义状态与引用数 |
| `blockCheck <文件>` | 保持原 JSON | 定位唯一所属图谱 + 文件，**仅对该图谱**执行 `loadFull` 与审计（省手机端 I/O）；JSON 中 `file` 保持干净相对路径，多图谱时新增可选字段 `graphName`、`graphRoot`，若有悬空引用命中其他图谱（查其他图谱缓存索引，不额外全量读盘；如需同步可加 `--fresh`）则新增 `crossGraphHints: Array<{ uuid, lineNumber, foundInGraphs }>`（**明确用 `lineNumber` 表示 1-based 行号**，避免与 `errors[i].line` 的 0-based 混用） |
| `blockNewId` | 保持原格式（顺手对同批生成的多个 UUID 互查重） | **跨全部已加载图谱**的 `index.ids` **以及本批已生成 UUID** 联合查重，避免多库或同批生成冲突 UUID |
| `help` | — | 更新帮助文案，说明重复 `--root`、`--roots`、`BRI_ROOTS`、`--graph` 用法与含逗号路径改用重复 `--root` 的提醒 |

> **手机端性能说明**：`blockFind --query` 无 `--file` 时会对全部目标图谱执行 `loadFull`（全量读取并解析磁盘 `.md`）。多库体量很大时（例如数千篇），文档需建议优先加 `--graph` 限定范围（本次改造不引入索引内嵌标题表，保持最小改动）。

### 极端数字参数统一夹紧与校验

在 `cli.ts` / 命令入口统一处理异常数值（避免 `NaN` 静默回退或负值引发 JS 怪异行为）：
- `--limit`：非有限数或 `< 1` 时报错或夹紧到 `[1, 200]`（绝不把负值传给 `.slice(0, limit)`）。
- `--depth`：`>= 0`（`-1` 会导致 `loadPartial` 一次不跑、所有块误报「不存在」）。
- `--max`：`>= 1`（`0` 或负数会让预算直接归零、什么都不展开）。
- `--ttl`：`>= 0`（秒）。
- `--start` / `--end`：1-based 且 `>= 1`；若同时提供且 `end < start`，直接报错提示。

### 文件路由兼容细节（关键坑）

`SKILL.md` 承诺「文件参数可以写 `示例笔记.md`、`pages/示例笔记.md` 或绝对路径」。因此 `cli-multi.ts` 里的 `resolveCliFile` 需同时满足：
1. **`exists` 回调统一查磁盘且必须 `isFile()`**（用 `fs.statSync(p).isFile()` 而非 `fs.existsSync(p)`，既防止刚新建、缓存未过期的笔记被挡在门外，也拦截把目录路径如 `pages/` 当文件传入导致的晦涩 `EISDIR` 报错）。
2. **绝对路径**：先对输入路径做 `realpath`（不存在时回退对父目录做 `realpath`）再走 `routeGraphFile`。**特别拦截 `graphRoot === undefined` 的情况**：`routeGraphFile` 分支 2 会放行磁盘存在但**不在任何已加载图谱根内**的绝对路径，此时必须直接报错「该文件不在任何已加载的图谱根内，请通过 `--root` 加载对应图谱」，**严禁**拿无关图谱的索引去硬解析它。
3. **相对路径**：
   - 先用 `routeGraphFile`（底层拦截 `..` 穿越与绝对路径逃逸）；
   - 未直接命中时，在允许的图谱集合内（受 `--graph` 限定）按顺序尝试：
     - 该图谱**实际存在**的正文目录名补前缀（例如从 `ctx.index.files` 首段或根目录第一层匹配 `NOTE_DIR_NAMES` 大小写不敏感，兼容 Linux 下的 `Pages/`、`Journals/`，而非只试硬编码小写）；
     - 图谱内 `index.files` 的 `endsWith("/" + p)`（**仍先拦截 `..` 逃逸与越界，且同时检测「跨图谱重名」和「同图谱内多处重名」**，有多个候选就报错列出全部候选，绝不静默挑第一个）；
   - 唯一命中时若 `!ctx.index.files[rel]`（例如刚新建尚未进入 30s 缓存的笔记），自动对该图谱**仅执行 1 次** `refreshIndex(..., { force: true })` 并写回缓存（顺手补齐 `AGENTS.md` §11 的索引刷新缺口）；**若刷新 1 次后仍不在 `ctx.index.files` 内**（例如该文件不在 `pages/` 或 `journals/` 索引范围内），立刻明确报错并说明原因，绝不循环刷新。
4. **`--graph` 解析与歧义区分**：先精确匹配归一化根路径（含 `realpath`）→ 再匹配唯一展示名/目录名；若匹配到多个图谱，返回「`--graph` 存在歧义」并列出候选完整路径，不误报「未加载」。

---

## 五、分阶段实施清单

### P1 · 核心模块移植、`tsconfig.cli.json` 与 `cli.ts` 拆分
- [ ] 从 VS Code 版移植 `bri-src/src/core/multiGraph.ts`、`bri-src/src/core/graphFileRouter.ts`
- [ ] 同步补齐 `bri-src/l10n/bundle.l10n.zh-cn.json` 中 `graphFileRouter.ts` 所需的 7 条 key（第 6 条改译 `--graph`），确保单测与 CLI 译文一致
- [ ] 局部加固 `bri-src/src/core/graphLocator.ts`（`isGraphContentFile` 增加 `path.isAbsolute(relative)`）
- [ ] 局部加固 `bri-src/index-store.ts`：`canonicalRootKey` 缓存归属比对、`readIndex` 完整性校验、`Object.hasOwn` 原型键安全、`SKIP_DIRS` 小写比对、可选 `excludeRoots` 防嵌套双算、`writeIndex` 失败清理 `.tmp` 与 `--cache` 目录拦截、`os.homedir()` 异常回退
- [ ] 核对未触碰 `bri-src/src/core/blockLine.ts`
- [ ] 新增 `bri-src/tsconfig.cli.json`，把 `cli*.ts`、`index-store.ts` 与 `src/core/**/*.ts` 纳入严格类型检查
- [ ] 拆分 `bri-src/cli.ts` 为 `cli.ts` + `cli-multi.ts` + `cli-read-commands.ts` + `cli-query-commands.ts`（全部控制在 400 行以内）
- [ ] 确保单图谱行为回归不变

### P2 · 独立缓存与多图谱上下文
- [ ] 在 `bri-src/cli-multi.ts` 实现 `resolveCliGraphRoots`（含 `realpath` 去重、`skippedRoots`、`BRI_ROOT=""` 空值过滤）、`resolveCachePathForRoot`、`loadGraphContexts`
- [ ] 实现 `resolveCliFile`（绝对路径 `realpath` + 拦截 `graphRoot === undefined`、兼容实际大小写 `Pages/`/`Journals/`、跨/同图谱重名拦截、未入缓存只刷新 1 次）与 `formatCrossGraphHints`、`resolveScopedContexts`（区分歧义 vs 未加载）
- [ ] 实现 `cli.ts` 中 `parseArgs`（已知布尔 flag 表、`--key=value`、缺值报错、拦截未知 `--flag` 如 `--graphRoot`、`--` 分隔符、重复 `--root` 数组收集）与轻量中文 `setTranslator`（第 6 条改译 `--graph`，未命中 key 继续占位符插值直通）

### P3 · 全命令多图谱接线
- [ ] 更新 `index`、`stats`、`blockFind`（合并全局排序 + 修正 `--file` 缺失报错）、`blockRef`（全角括号剥离 + 共享预算且 `<= 0` 不打印空标题 + 任意 UUID 缺失即 `--fresh` + `--graph` 跨库提示 + 按行末尾汇总提示）、`blockNote`（`--summary` 行内 + 完整模式末尾汇总提示）、`blockBacklinks`（空 UUID 校验 + 有定义或有引用即输出）、`blockCheck`（保留 `file` 相对路径，新增可选 `graphName`/`graphRoot`/`crossGraphHints` 且用 1-based `lineNumber`）、`blockNewId`（跨全库 + 同批查重）与 `printHelp`
- [ ] 注意保持 `blockRef`、`blockNote --summary`、`blockFind --outline` 的原有位置敏感约束与 `── 第 N–M 行原文 ──` 锚点输出格式

### P4 · 单元测试、构建与端到端验证
- [ ] 移植 `bri-src/src/test/multiGraph.test.ts`、`bri-src/src/test/graphFileRouter.test.ts`（核对第 6 条 `--graph` 译文）
- [ ] 新增 `bri-src/src/test/cliMulti.test.ts`（覆盖：`parseArgs` 布尔 flag 不吞位置参数/`--key=value`/未知 flag 拦截/缺值报错、`--` 分隔符、重复 `--root` / `--roots` / `BRI_ROOTS` / `BRI_ROOT=""` / `",,, ;;"` 优先级与去重、文件误当 `--root` 拦截、`symlink`/junction 别名路径去重（含 `--root` 与绝对 `--file`）、`skippedRoots`（含退化为单图谱仍不隐藏）、嵌套图谱 `excludeRoots` 防双算、独立缓存路径派生与 `--cache` 目录拦截、`readIndex` 损坏缺字段重建与 `Object.hasOwn` 原型键安全、Windows/POSIX 大小写归一化与缓存命中、`resolveCliFile` 实际大小写目录缩写/目录路径 `isFile()` 拦截/未加载图谱绝对路径拒绝/跨库与同库冲突/新建文件只刷新 1 次、`blockFind` 全局排序与负 `--limit` 夹紧、`blockRef` 重复 UUID 去重/一老一新 UUID 触发 `--fresh`/预算耗尽无空标题/`--start > --end` 与负 `--depth`/`--max` 防护、`blockNote --summary` 行首 `- 第 ` 计数不破坏、`blockBacklinks` 跨库错引可见、跨库提示、`blockCheck` 1-based `lineNumber`、多库与同批联合查重、translator 未映射 key 插值直通）
- [ ] 在 `bri-src/` 运行 `npm run typecheck`、`npx tsc -p tsconfig.cli.json --noEmit` 与 `npm test`（确认原有 `blockParser.test.ts` 末尾空串测试仍全绿；还原 `npm install` 误改的 `package-lock.json`）
- [ ] 运行 `esbuild`（`--target=node18`）构建 `Skills/RikkaHub-block-reference-interpreter/scripts/bri.js` 并执行 `node --check`
- [ ] 在双图谱沙盒 `d:\Projects\Intermediate Products\multi-graph-test-workspace\` 实跑全部 CLI 命令（含：
  - 单图谱向后兼容回归（含显式 `--cache` 单文件）
  - 双图谱 `index` / `stats` 与独立缓存互不覆盖 + `skippedRoots` 展示
  - 同名 `pages/大纲.md` 不传 `--graph` 冲突报错、传 `--graph` 唯一命中、传 `大纲.md` 缩写正常解析
  - 传入未加载第三目录的绝对路径被明确拒绝
  - 误传 `--graphRoot` 被拦截并提示改用 `--graph`
  - 同 UUID `99999999-9999-4999-8999-999999999999` 多库同时列出（且 `--max` 总预算生效）
  - 小说库误引理论库 UUID `11111111-1111-4111-8111-111111111112` 在 `blockRef --file`、`blockRef <uuid> --graph graph-novel`、`blockNote`（含 `--summary`）、`blockCheck` 下只提示不跨库渲染
  - `blockFind --query` 联合搜索带 `[graph-theory]` / `[graph-novel]` 前缀且全局按分数排序
  - `blockBacklinks` 多图谱分组输出（能同时看到定义库与误引库）
  - `blockNewId` 全库联合查重
  - 刚新建 `.md` 笔记不传 `--fresh` 也能被 `blockFind --outline` / `blockRef --file` 自动刷新命中
  - 同名文件夹父目录消歧（临时目录验证）
  - `--root` 与绝对 `--file` 别名路径（junction/symlink）去重与归属验证）

### P5 · 文档、行尾符与脚本更新
- [ ] 新增仓库根 `.gitattributes`（锁定 `*.sh`、`*.js`、`*.ts`、`*.md`、`*.json` 为 `text eol=lf`），防止 Windows `core.autocrlf=true` 让 `bri.js` / `bootstrap.sh` 带上 `\r` 导致手机端 Linux 报错 `bad interpreter` / `'node\r'`
- [ ] 字节级校验 `Skills/RikkaHub-block-reference-interpreter/scripts/bri.js` 与 `bootstrap.sh` 均不含 CR (`\r`, 0x0D)
- [ ] 更新 `Skills/RikkaHub-block-reference-interpreter/SKILL.md`（AI 必读：多图谱传入方式、`--graph` 消歧、输出前缀与跨库不渲染规则、缓存路径变更说明、多库 `blockFind --query` 建议加 `--graph`）
- [ ] 更新 `AGENTS.md`（拆分后的源码结构、`tsconfig.cli.json`、独立缓存布局、新增验收项、手机端真机 POSIX 验收命令、最新测试数与产物体积/md5）
- [ ] 更新 `README.md`（多图谱用法示例、测试数量与产物体积）
- [ ] 更新 `bootstrap.sh`（解析 `/proc/self/mountinfo` 时把 `\040` 解码回真实空格，避免含空格路径探测失败；探测候选时同时认大小写不敏感 `pages/` 与 `journals/`；探测到多个候选笔记库时支持逐个 `bri stats` 验证并打印 `BRI_ROOTS` 示例，不强制选一个）
- [ ] 核对 `Skills/RikkaHub-block-reference-interpreter/` 目录纯净（仅 `SKILL.md`、`references/grammar.md`、`scripts/bri.js`）

---

## 六、仓库外后续同步提醒（实施完成后人工确认）

1. **手机端运行时目录**：将更新后的 `Skills/RikkaHub-block-reference-interpreter/` 同步覆盖到 `/skills/RikkaHub-block-reference-interpreter/`，并确认 `scripts/bri.js` 可执行。
2. **系统提示词仓库** `Louis-15/System-Prompt`：如手机端需要默认启用多个笔记库，在提示词中补充 `BRI_ROOTS` 环境变量配置（单库继续用 `BRI_ROOT` 即可）。
3. **版本与提交**：代码改完 + 全部验证通过后停下汇报改动范围与测试结果，等待明确指令后再提交/推送。

---

## 七、风险与注意事项

| 风险 | 应对措施 |
|---|---|
| `npm run typecheck` 漏检 CLI 与 `index-store.ts` | 新增 `tsconfig.cli.json` 并列入 P4 必跑校验 |
| `cli.ts` 拆分过程中引入单图谱输出格式回归 | P1 先拆完对比单图谱输出，再做 P3 多图谱扩展 |
| `blockLine.ts` 末尾空串修复被误覆盖 | 仅移植 `multiGraph.ts`、`graphFileRouter.ts` 与 `graphLocator.ts` 单点加固 |
| Android `/sdcard` 与 `/storage/emulated/0` 别名把同一库算两遍 | 去重前先经 `fs.realpathSync`（失败回退 `path.resolve`） |
| 报错文案照搬 `graphRoot` 导致手机端 AI 传错参数 | 第 6 条中文映射改译为 `--graph`，并区分「歧义」与「未加载」 |
| 未映射的 `t()` 文案丢失参数插值 | 轻量 translator 对未命中 key 必须回退到 `{0}` 占位符插值 |
| Windows/POSIX 大小写或 `/sdcard` 别名导致缓存反复全量重建 | `refreshIndex` 按 `canonicalRootKey`（`realpath` + `normalizeGraphKey`）比较缓存归属 |
| Windows `core.autocrlf=true` 让 `bri.js`/`bootstrap.sh` 带 `\r` 在手机上启动报错 | 新增 `.gitattributes` 锁定 LF，并在 P5 字节级检查无 `\r` |
| 绝对路径指向未加载的第三个库被误拿来配无关索引 | 拦截 `routeGraphFile` 返回的 `graphRoot === undefined`，报错提示用 `--root` 加载 |
| 未知参数（如 `--graphRoot`）被悄悄忽略导致无限定全库乱跑 | `parseArgs` 显式校验未知 `--flag` 并提示改用 `--graph` |
| Linux 上目录名为大写 `Pages/` 时缩写补前缀失效 | 补前缀时按图谱实际存在的大小写目录名匹配，不写死小写 |
| 非索引目录（如根目录 `drafts/`）触发死循环刷新 | `resolveCliFile` 最多刷新 1 次，仍不在缓存则明确报错 |
| `l10n/bundle.l10n.zh-cn.json` 缺 7 条路由 key 导致单测失败 | 同步补齐 `l10n` bundle，保持 CLI 内联映射与测试一致 |
| `blockCheck` 跨库提示行号与 `errors[i].line` 0/1-based 混淆 | 跨库提示统一使用 `lineNumber`（1-based）并在说明中标明 |
| 失效路径被静默忽略，AI 以为空库 | 除 `stderr` 外，在 `stats` / `index` JSON 中显式返回 `skippedRoots` |
| `parseArgs` 吞位置参数、不支持 `=` 写法或数组化 `--root` 丢失值 | 声明已知布尔 flag 列表、支持 `--key=value`、缺值报错、独立收集 `--root` / `--roots` 数组 |
| `--roots` / `BRI_ROOTS` 分隔符与 Windows 盘符或含逗号目录名冲突 | 仅按 `,`、`;` 或换行分隔（不用 `:`）；含逗号/分号目录名改用重复 `--root` |
| 多库下 `blockFind --query` 全量扫盘偏慢 | 保持最小改动，文档建议多库搜索优先传 `--graph` 限定范围 |
| 跨库搜索低分结果挤掉高分精确匹配 | 全局合并后按 `score` 排序再 `slice(0, limit)` |
| 多个 UUID 一老一新时不触发 `--fresh` | 只要任意一个 UUID 在全部目标图谱未命中，就刷新复查 |
| 同 UUID 多库命中撑爆手机端上下文或打印空标题 | 共享/递减 `--max` 总预算，`<= 0` 时立刻停下；重复 UUID 先去重 |
| 极端数字参数（`--limit -1`、`--depth -1`、`--start > --end`）导致静默错乱 | 统一夹紧与校验（防止 `.slice(0, -1)`、返回空图、预算归零） |
| 缓存文件半损坏或误传 `toString` / `__proto__` 当 ID/文件名 | `readIndex` 校验全字段；查缓存表一律用 `Object.hasOwn` |
| 嵌套父子目录当成两个图谱导致文件双算 | `walkMarkdown` 支持 `excludeRoots` 跳过子图谱目录 |
| `bootstrap.sh` 遇到含空格的挂载路径失效 | 解码 `/proc/self/mountinfo` 中的 `\040` 转义空格 |
| `blockNote --summary` 改行首后截断条数统计归零 | 跨库提示只加在行尾，保留行首 `- 第 ` 格式 |
| `bri.js` 与 `bri-src/` 失步 | 唯一路径是修改 `bri-src/` 后重新跑 `esbuild`，绝不手改 `bri.js` |
