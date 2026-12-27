# RikkaHub 版跨笔记检索、标签树与目录树移植计划（VS Code v0.6.2 → RikkaHub）

> 编写于 2026-12-27（已完成**两轮源码级深度审计 + 红队压力审查**，累计修补 11 处接口矛盾、冷缓存双倍解析、二级传递失效、文件名缩写盲区、多图谱合并、边界参数与提示词越界隐患） | 状态：待确认开始实施（尚未修改任何源码）
>
> **上游基准**：`VS-Code-block-reference-Interpreter` **`v0.6.2`**（commit `49ff675`，含 `v0.6.0` / `v0.6.1` 全套跨笔记检索能力及 `v0.6.2` 实测打磨修复）
>
> **参考实现**：`Antigravity-block-reference-Interpreter` **`v0.6.2`**（commit `e559b03`，无编辑器内存态 `overrides` 的独立进程适配参考）
>
> **目标仓库**：`d:\Projects\Block-Reference-Interpreter\RikkaHub-block-reference-interpreter`（当前基线 `0.5.8`，commit `95fbbf9`；**未经用户当轮明确授权，严禁改版本号、提交、打 tag 或 push**）
>
> **真实笔记库（仅只读验证）**：`d:\扁舟听雨工作室\网文创作理论`（`outline-assistant/tag-tree.md` 105 标签 + `moc-tree.md` 54 目录页已就绪）
>
> **目录纯净提示**：本计划文档放在仓库根 `docs/` 下，**严禁放入 `Skills/RikkaHub-block-reference-interpreter/`**（RikkaHub 会将该目录整体当 Skill 加载）。

---

## 一、移植目标与范围界定

将 VS Code 版 `v0.6.2` 的**跨笔记检索、标签树、白名单目录树、三类概念桥梁与 `v0.6.2` 实测打磨修复**，完整移植到 RikkaHub 手机端「**单文件 CJS CLI（`bri.js`）+ Skill（`SKILL.md`）**」架构中：

1. **纯 Core 层（`bri-src/src/core/`）**：原样迁入上游 `v0.6.2` 验证通过的 **12 个零宿主依赖模块**（自动包含 `v0.6.2` 的 `[总入口]` 去重与体检 0 条显式展示修复，以及 `4969f62` 跨平台路径修复）；**严格保留** RikkaHub 独有的 `blockLine.ts`（`splitLines` 去除末尾空串修复）与已对齐的 `multiGraph.ts` / `graphFileRouter.ts` / `graphLocator.ts`。
2. **CLI 适配层（`bri-src/cli*.ts` + `bri-src/index-store.ts`）**：
   - 新增 **2 个只读 CLI 命令**：**`tagList`** 与 **`noteFind`**（命令总量由 8 个扩充至 **10 个**）；
   - 既有 8 个命令（`index`、`stats`、`blockRef`、`blockNote`、`blockBacklinks`、`blockFind`、`blockCheck`、`blockNewId`）的参数与核心输出保持 100% 向后兼容（仅微调 `blockFind --outline` 折叠深层标题提示文案以同步 `v0.6.2`）；
   - 同步加固 `index-store.ts` 的 `SKIP_DIRS`，加入 `'outline-assistant'` 防止非标准布局回退扫描误把配置树当普通笔记索引。
3. **测试与构建层（`bri-src/src/test/` + `bri-src/tsconfig*.json` + `Skills/.../scripts/bri.js`）**：
   - 迁入上游 8 组核心单测，并新建独立测试文件 `bri-src/src/test/cliNoteTools.test.ts` 覆盖新命令全部单/多图谱与边界场景；
   - 同步更新 `bri-src/l10n/bundle.l10n.zh-cn.json`（供 `vitest` 全绿）与轻量运行时翻译模块 `bri-src/cli-i18n.ts`（只打包 ~7 KB 必需译文，且将引导文案适配为 CLI `--flag` 写法）；
   - 使用 `esbuild`（`--target=node18`）重新构建 `Skills/RikkaHub-block-reference-interpreter/scripts/bri.js`，并保持全部运行时文件为 LF（无 `\r`）。
4. **文档与配套提示词更新**：
   - 更新 `Skills/RikkaHub-block-reference-interpreter/SKILL.md`（AI 唯一自动加载的运行时说明书，严守 `SkillValidator.kt` frontmatter 限制）；
   - 更新仓库根 `README.md` 与 `AGENTS.md`（修正 §0/§7/§9/§11 基线与新命令验收清单）；
   - **不修改** `bri-src/src/vscode/`（沿用 `0.5.8` 策略，只维护 Core + CLI 层，保持 `npm run typecheck` 通过）；
   - 在 M4 同步更新仓库外 `d:\Coding\System-Prompt\` 下的两份 RikkaHub 提示词（`RikkaHub-网文理论大师.md` 与 `RikkaHub-网文开车词汇大师.md`，按各自参考范围规则精准适配），并给出手机端 `/skills/` 运行时同步命令指引。

---

## 二、VS Code v0.6.2 vs RikkaHub CLI 关键差异与防坑决策

源码级深度比对后，确认以下 **10 处架构差异与关键暗坑**，施工前统一口径：

| 编号 | 维度 | VS Code `v0.6.2` / Antigravity `v0.6.2` | RikkaHub 手机端 CLI 适配方案 |
|---|---|---|---|
| R1 | **头号暗坑：`GraphIndex` 路径契约** | `GraphIndex` 中所有 `filePath` 均为**绝对路径**；`buildGraphLinkSnapshot(graphRoot, index)` 内部调用 `isAssistantConfigPath(filePath, graphRoot)` 与 `path.relative(graphRoot, parsed.path)` | **源码深挖发现**：RikkaHub 现有 `cli-multi.ts` 的 `loadFull()` 传入 `GraphIndex` 的 key 是**相对路径** `e.rel`（如 `pages/傲娇.md`），直接喂给 `buildGraphLinkSnapshot` 会导致 `path.relative` 拿 `cwd` 当基准、彻底算乱 `relKey`！<br>**解法**：不动现有 `loadFull()`（零回归）；在 `cli-note-commands.ts` 新增 `loadFullForNoteSnapshot(ctx)`，以 `ctx.canonicalPath` 为基准扫描并传入 `path.join(ctx.canonicalPath, e.rel)` 作为 `GraphIndex` 的绝对路径 key，再传 `ctx.canonicalPath` 给 `buildGraphLinkSnapshot`；渲染时 `formatPath(absPath)` 用 `path.relative(ctx.canonicalPath, absPath)` 转回 `pages/xxx.md`（多图谱加 `[displayName] ` 前缀）。 |
| R2 | **Android `/sdcard` 别名路径、未加载目录、`foo.md` 缩写与内层 `findNotes` 二级传递盲区** | 桌面端主要处理盘符大小写 / `file://` URI；`resolvePageSelector` 对带 `.md` 但省略 `pages/` 的短名（如 `"傲娇.md"`）会返回 `undefined` | 手机端常混用 `/sdcard/...` 与 `/storage/emulated/0/...`，且 `SKILL.md` 承诺文件参数可写 `示例笔记.md`。<br>**红队审计发现二级陷阱**：仅在外层 `routeScopedTarget` 兼容 `"傲娇.md"` 不够，因为内层 `findNotes` / `runMocSearch` 仍会调用上游原版 `resolvePageSelector`，若原样透传 `"傲娇.md"` 仍会在内层报未找到！<br>**解法**：<br>① `--related-to` / `--in-moc` 先经 `cleanRawPath` 剥引号再判 `path.isAbsolute`；若为绝对路径，经 `resolveCanonicalPath(raw)` 对齐真实路径并用 `isPathWithinRoot` 校验是否落在当前 `scoped` 图谱内（未加载第三目录或被 `--graph` 排除直接报错）；<br>② 在 `cli-note-commands.ts` 封装 `resolveCliNoteSelector(snapshot, selector)` 兼容 `pages/<name>`、`journals/<name>` 与去 `.md`（同库多候选报错防误选）；<br>③ **`routeScopedTarget` 命中实体页时，把命中的 `page.path`（绝对路径）作为规范化后的 `resolvedRelatedTo` / `resolvedInMoc` 传给 `findNotes`**——已验证 `findNotes` / `runMocSearch` 展示标题用 `page.pageName` 而非入参路径，因此既保证内层 100% 命中，又保持输出标题优雅。 |
| R3 | **CLI 命令与 kebab-case 参数设计** | 工具对象参数（`includeIssues`、`inMoc`、`relatedTo`、`tags: string[]`、`tagMode`、`includeChildren`、`maxMocDepth`、`includeContent`、`graphRoot`） | 新增命令 `tagList` 与 `noteFind`，参数沿用现有 CLI 风格（详见第三节）：<br>• `tagList`：`--issues`（兼容别名 `--include-issues`）、`--limit`、`--max`、`--graph`<br>• `noteFind`：`--query`（或位置参数）、`--tags`（支持重复传参 + 全/半角逗号/分号拆分，**绝不拆顿号 `、`**）、`--tag-mode <all\|any>`、`--include-children`、`--related-to`、`--in-moc`、`--moc-depth`（兼容别名 `--max-moc-depth`）、`--no-content`（兼容 `--include-content=false`）、`--limit`、`--max`、`--graph`<br>• `parseArgs` 显式拦截高频 camelCase / 单数误用（`--inMoc`、`--relatedTo`、`--tagMode`、`--includeChildren`、`--includeIssues`、`--maxMocDepth`、`--includeContent`、`--tag`、`--graphRoot`）并报错指路。 |
| R4 | **轻量中文翻译与 CLI 参数文案对齐** | 加载完整 38 KB `l10n/bundle.l10n.zh-cn.json`；提示文案写 `#noteFind`、`graphRoot`、`inMoc` 等 | **发现**：12 个新 Core 模块共用到 67 条 `t(...)` key（序列化仅 ~6.7 KB），其中 ~12 条提示文案含 VS Code 参数名。<br>**解法**：<br>① `bri-src/l10n/bundle.l10n.zh-cn.json` 增量补齐 VS Code `v0.6.2` 缺失键（保留既有 `--graph` 差异项，0 重复键），确保 `vitest` 跑 8 组原样迁入的上游单测 100% 全绿；<br>② 抽离 `bri-src/cli-i18n.ts` 仅内联这 7 + 67 + 3 条运行必需译文（~7 KB，不打包 38 KB 全量 VS Code UI 翻译），并将提示文案中的 `#noteFind` / `inMoc` / `relatedTo` / `tags` / `tagMode` / `includeChildren` / `maxMocDepth` / `graphRoot` / `limit` 精准改译为 CLI 的 `--flag` 写法，防止手机端 AI 照着提示传错参数！ |
| R5 | **`outline-assistant/` 读取与防误索引** | VS Code 优先内存文档回退 `fs`；Antigravity 直读 `fs` 且默认 `exclude` 含 `outline-assistant/**` | ① 新建 `bri-src/cli-assistant-files.ts`：按需 `fs.readFileSync` 读取 `<ctx.canonicalPath>/outline-assistant/{tag-tree.md, moc-tree.md}`（`isFile()` 校验 + UTF-8 剥除可选 BOM `\uFEFF`，缺失返回 `undefined` 静默降级），严格对齐解析选项（`tag-tree.md` 传 `stripHashPrefix: true`，`moc-tree.md` 传 `stripHashPrefix: false, inferSingleRootAsIndex: true`）；<br>② 在 `bri-src/index-store.ts` 的 `SKIP_DIRS` 增加 `'outline-assistant'`，防止无 `pages/`/`journals/` 的非标准布局回退全盘扫描时将配置树误索引为普通笔记。 |
| R6 | **输出字符预算与 `hideProperties`** | 配置项 `maxOutputChars`（默认 `20000`）；使用 30+ 项 `DEFAULT_HIDDEN_PROPERTIES` | ① `tagList` 与 `noteFind` 复用现有 `--max` 参数（默认值 **`20000`**，经 `parsePositiveInt` 校验）；多图谱时按 `Math.max(1000, Math.floor(maxChars / count))` 均分给单图谱渲染器 + 顶层总长度兜底；<br>② 调用 `findNotes` 时省略 `hideProperties`，让 Core 自动使用 `core/hiddenProperties.ts` 的 30+ 项默认集合。 |
| R7 | **无状态 CLI 性能：避免冷缓存双倍解析** | 常驻进程，内存 `GraphIndex` 常驻复用 | **源码审计发现重大性能隐患**：`main()` 目前在 `switch (cmd)` 前无条件调 `loadGraphContexts()`，若冷缓存或超 30s TTL，跑 `tagList`/`noteFind` 会先全量解析 1162 篇建 `index.json`，紧接着 `loadFullForNoteSnapshot` **再全量解析第二遍**，且传 `--graph A` 时还会白白 stat/刷新未选中的图谱 B/C！<br>**解法**：`tagList` / `noteFind` 完全不依赖 `index.json`，在 `main()` 中为这两条命令分流走轻量 `createNoteGraphTargets(roots)`（只算 `canonicalPath` / `displayName` / `excludeRoots`，**0 次磁盘 stat、0 次冷重建**），只对 `--graph` 筛选后的图谱读盘解析 **1 遍**（冷启动耗时直接砍半，多库指定 `--graph` 对他库 0 I/O）；同步将 `cli-router.ts` 的 `resolveScopedContexts` 放宽为泛型 `Pick<GraphContext, 'root' \| 'canonicalPath' \| 'canonicalKey' \| 'displayName'>` 以复用完全一致的 `--graph` 消歧逻辑。仍保持 `INDEX_VERSION = 2` 不变，不引入额外二级缓存。 |
| R8 | **严禁覆盖 `blockLine.ts` 与 `src/vscode/`** | VS Code `blockLine.ts` 保留末尾空串；`src/vscode/` 持续演进 | ① **严禁覆写 `bri-src/src/core/blockLine.ts`**（保留 `splitLines` 去除末尾空串修复，对应 `AGENTS.md` §8.3 与 `blockParser.test.ts`）；经核查 12 个新模块均未直接调用 `splitLines`；<br>② **不改动 `bri-src/src/vscode/`**，保持最小改动且 `npm run typecheck` 全绿。 |
| R9 | **`tsconfig.json` vs `tsconfig.cli.json` 双检隔离** | 单一 `tsconfig.json` | 本仓 `tsconfig.json` 设了 `"rootDir": "src"`，因此 `src/test/` 下引用 `../../cli*` 的测试文件（如现有 `cliMulti.test.ts` 和新增 `cliNoteTools.test.ts`）必须列入 `tsconfig.json` 的 `exclude`，同时加入 `tsconfig.cli.json` 的 `include`，验收时两者**必须都跑**。 |
| R10 | **RikkaHub Skill 校验与 LF 硬约束** | 无 `SkillValidator.kt` 限制 | ① `SKILL.md` frontmatter 必须满足：`name === "RikkaHub-block-reference-interpreter"`、`description` ≤ 1024 字符、**不含 `: `（冒号+空格）**、不含 Tab；<br>② 仓库 `.gitattributes` 已锁定 LF，构建与改文档后必须字节级校验 `bri.js`、`SKILL.md`、`bootstrap.sh` 均不含 CR（`\r` / `0x0D`）。 |

---

## 三、新命令接口契约与多图谱行为矩阵

### 3.1 `tagList` 命令

```bash
bri tagList [--issues] [--limit N] [--max N] [--graph <选择>] --root <笔记库>
```

| 参数 | 类型 | 默认值 | 校验与行为 |
|---|---|---|---|
| `--issues`（兼容 `--include-issues`） | boolean | `false` | 同步体检 `outline-assistant/tag-tree.md` 与 `moc-tree.md`（含 `v0.6.2` 修复：0 条健康项也显式输出 `0`、`[总入口]` 不重复） |
| `--limit <N>` | int | `200` | 夹紧到 `[1, 200]` |
| `--max <N>` | int | `20000` | `parsePositiveInt`（`< 1` 或非数字报错）；多图谱按图谱数均分并总预算兜底 |
| `--graph <选择>` | string | 全部已加载图谱 | 复用 `resolveScopedContexts`（精准区分「名称歧义」与「未加载」） |

- **误用拦截**：若向 `tagList` 传入位置参数（如 `bri tagList 人物`），直接报错提示「`tagList` 不接受位置参数；按标签查笔记请改用 `bri noteFind --tags "人物"`」，避免 AI 误以为能过滤。
- **多图谱行为**：遍历 `scoped` 全部图谱，用 `ctx.displayName` 作为标题（`showHeader: scoped.length > 1`），每个图谱独立读取各自的 `outline-assistant/{tag-tree,moc-tree}.md` 与链接快照，段间 `\n\n` 拼接后再经总字符预算 `truncateOutput(..., maxChars)` 兜底。

### 3.2 `noteFind` 命令

```bash
bri noteFind [--query "词1 词2"] [--tags "标签1,标签2"] [--tag-mode all|any] \
  [--include-children] [--related-to "笔记或概念"] [--in-moc "目录页"] \
  [--moc-depth N] [--no-content] [--limit N] [--max N] [--graph <选择>] --root <笔记库>
```

| 参数 | 类型 | 默认值 | 校验与行为 |
|---|---|---|---|
| `--query <词>` | string | 无 | 也可接受位置参数（未传 `--query` 且有位置参数时用 `positional.join(' ')` 兜底；**同时传 `--query` 与位置参数时直接报错**防静默丢词）；空格分隔短词，严格 AND + 同区共现排序 |
| `--tags <标签>` | repeatable string | `[]` | 支持重复传入（`--tags 人物 --tags 心理`）以及全/半角逗号 `,` `，` 与分号 `;` 拆分，**严禁按中文顿号 `、` 拆分**（保护 `喜剧、笑点` 等合法标签）；`--tags=` 空值或拆完为空（如 `--tags "   "` / `--tags ",,,"`）直接报错；去重去空 |
| `--tag-mode <all\|any>` | enum | `all` | 仅接受 `all` / `any`（大小写无关），传入其他值或空值直接报错 |
| `--include-children` | boolean | `false` | 按各图谱各自的 `tag-tree.md` 展开子孙标签 |
| `--related-to <目标>` | string | 无 | 笔记名、相对路径、`示例笔记.md` 缩写、绝对路径（先 `cleanRawPath` 再 `resolveCanonicalPath` 兼容 `/sdcard` 并拦截未加载第三目录）、`[[概念]]` 或概念桥梁名；`--related-to=` 空值报错 |
| `--in-moc <目录>` | string | 无 | 已登记目录页名、相对路径、`目录.md` 缩写或绝对路径（先 `cleanRawPath` 再 `resolveCanonicalPath` 并拦截未加载第三目录）；未配置 `moc-tree.md` 时支持传任意笔记名做单层查阅；`--in-moc=` 空值报错 |
| `--moc-depth <N>`（兼容 `--max-moc-depth`） | int | `3` | 夹紧到 `[1, 5]`（与 `parseLimit` 风格一致）；同时传 `--moc-depth` 与 `--max-moc-depth` 且数值不同时直接报错冲突 |
| `--no-content`（兼容 `--include-content=false`） | boolean | `false`（即默认搜正文） | 传入 `--no-content` 或 `--include-content=false` 时关闭正文匹配（仅搜标题/标签/目录结构）；同时传 `--no-content` 与 `--include-content=true` 直接报错冲突 |
| `--limit <N>` | int | `20` | 夹紧到 `[1, 50]` |
| `--max <N>` | int | `20000` | `parsePositiveInt` |
| `--graph <选择>` | string | 全部已加载图谱 | 复用 `resolveScopedContexts` |

- **全空保护**：`query`、`tags`、`relatedTo`、`inMoc` 全空时直接输出 `renderNoteFind({ mode: 'usage', hits: [] })`（使用 CLI `--flag` 译文），**不加载全库也不倾倒全库**。
- **多图谱隔离与冲突规则**（与 VS Code / Antigravity `v0.6.2` 100% 一致）：
  1. 传 `--related-to` 或 `--in-moc` 时，严格限定在目标所属图谱内解析；
  2. 同时传 `--related-to` 与 `--in-moc` 必须归属同一图谱：显式跨图谱直接报错拒绝；未传 `--graph` 且 `--related-to` 已唯一确定图谱时，`--in-moc` 直接在该图谱内解析，防止多库同名目录误报冲突；
  3. 同名实体页或目录页在多图谱冲突时，显式报错列出全部图谱候选并提示用 `--graph` 消歧，绝不静默挑第一个；
  4. `--related-to` 在全部目标图谱均未命中实体页且未传 `--in-moc` 时，回退检查**未建页概念桥梁**：单库命中返回单库反链，多库命中按 `## [displayName]` 分节展示并均分预算；
  5. 仅传 `--tags` / `--query` 的多图谱联合查询（完整对齐 VS Code / Antigravity `v0.6.2` 合并契约）：
     - 各图谱按各自 `tag-tree.md` 独立以 `limit: 50` 展开与打分；
     - 完整合并并重排：`hits`（按 `score` 降序 → `pageName` 中文序再 `.slice(0, limit)`）、`totalHitCount`（累加）、`fallbackPartialHits`（当 `mergedHits.length === 0` 时按 `score` 降序取前 5）、`conceptHints`（按 `refCount` 降序取前 5）、`suggestedTags`（去重取前 6）；
     - 维护 `pathOwner: Map<string, NoteGraphTarget>` 并做非空保护，输出路径统一带 `[displayName] ` 前缀（单图谱不加前缀），最终经 `truncateOutput(..., maxChars)` 兜底总长度。

---

## 四、代码拆分与 400/600 行体量守则

严格遵守工作区 400 行警戒线 / 600 行红线与「拆源码同步拆测试」原则：

| 文件 | 现有行数 | 改动类型 | 预估行数 | 说明 |
|---|---:|---|---:|---|
| `bri-src/index-store.ts` | 430 | 极微调 | 431 | 仅 `SKIP_DIRS` 加 `'outline-assistant'` 1 行 |
| `bri-src/cli-multi.ts` | 420 | **零改动** | 420 | 已过警戒线，绝不追加新代码（`ParsedCliArgs` 在 `cli.ts` 扩展 `CliArgs`，不改 `cli-multi.ts`） |
| `bri-src/cli-router.ts` | 254 | 极微调 | 256 | 仅放宽 `resolveScopedContexts` 为泛型 `Pick<GraphContext, ...>`，供轻量图谱目标复用 |
| `bri-src/cli-query-commands.ts` | 400 | 极微调 | 401 | 仅在 `outline` 折叠提示补充 `v0.6.2` 提醒，**不加新命令** |
| `bri-src/cli-read-commands.ts` | 389 | **零改动** | 389 | 保持不动 |
| `bri-src/src/core/blockLine.ts` | 150 | **零改动** | 150 | 严禁覆盖 `splitLines` 去末尾空串修复 |
| `bri-src/src/core/backlinkHtml.ts` | 416 | **零改动** | 416 | 保持不动 |
| `bri-src/cli.ts` | 280 | 瘦身+接线 | ~255 | 抽走译文至 `cli-i18n.ts`；扩充 `parseArgs`、`printHelp` 与 `main()` 分发 |
| `bri-src/cli-i18n.ts` | 新建 | 新建模块 | ~135 | 轻量中文翻译表（7 路由 + 67 跨笔记 + 3 多图谱路由，CLI `--flag` 适配） |
| `bri-src/cli-assistant-files.ts` | 新建 | 新建模块 | ~65 | 读取与解析 `outline-assistant/{tag-tree,moc-tree}.md`（剥除 BOM） |
| `bri-src/cli-note-commands.ts` | 新建 | 新建模块 | ~320 | `loadFullForNoteSnapshot`、`cmdTagList`、`cmdNoteFind` 与多图谱路由/重排 |
| `bri-src/src/core/<12 新模块>` | 新建 | 原样迁入 | 95–399 | 见 M1 表格（`noteSearchRender.ts` 399 行、`outlineListTree.ts` 318 行，均 ≤ 400 行） |
| `bri-src/src/test/cliMulti.test.ts` | 444 | **零改动** | 444 | 已超 400 行警戒线，不往里堆新测试 |
| `bri-src/src/test/cliNoteTools.test.ts` | 新建 | 新建测试 | ~340 | 专门覆盖 `parseArgs` 新 flag、`cli-i18n`、`tagList`、`noteFind` 全场景 |

---

## 五、分阶段施工路线（M0 → M4）

### M0：前置依赖、索引排除与翻译配置

1. **`bri-src/index-store.ts`**：`SKIP_DIRS` 增加 `'outline-assistant'`（保证回退全盘扫描模式绝不把配置树扫进索引）。
2. **`bri-src/l10n/bundle.l10n.zh-cn.json`**：以「保留本仓既有 1 条 `--graph` 差异译文 + 增量补齐 VS Code `v0.6.2` 缺失的 103 条键」方式合并，校验 JSON 语法合法且 **0 重复键**（确保后续 M1 迁入 8 组单测时 `vitest.setup.ts` 零缺键）。
3. **`bri-src/tsconfig.json` & `bri-src/tsconfig.cli.json`**：
   - `tsconfig.json` 的 `exclude` 新增 `"src/test/cliNoteTools.test.ts"`；
   - `tsconfig.cli.json` 的 `include` 新增 `"cli-i18n.ts"`、`"cli-assistant-files.ts"`、`"cli-note-commands.ts"`、`"src/test/cliNoteTools.test.ts"`。

**M0 验证**：`npm run typecheck`、`npx tsc -p tsconfig.cli.json --noEmit`、JSON 重复键校验通过。

---

### M1：纯 Core 12 模块 + 8 组单测原样迁入

从 `VS-Code-block-reference-Interpreter`（`v0.6.2` / `49ff675`）原样迁入以下 **12 个纯 core 模块**至 `bri-src/src/core/`：

| 分层 | 文件（`bri-src/src/core/`） | 行数 | 核心职责 |
|---|---|---:|---|
| 标签与大纲 | `pageTags.ts` | 103 | 前言区 `tags::` 解析（全/半角逗号切分、`、` 不切分、保留中文括号） |
| | `outlineListTree.ts` | 318 | 纯 `- ` 大纲与 `index::` 解析、多父 DAG、环检测、纯 `- ` 渲染 |
| | `tagLint.ts` | 171 | `auditTags` + `auditMocTree`（未登记、缺父、悬空、环、大小写、缺失目录页） |
| 信号与概念桥 | `noteSignals.ts` | 307 | `WeakMap` 单文件信号缓存、有效正文字数、空占位/系统页、`isAssistantConfigPath` |
| | `noteLinks.ts` | 301 | `buildGraphLinkSnapshot`、`resolvePageSelector`、三类概念桥梁汇总、`___` ↔ `/` |
| 目录树引擎 | `mocIndex.ts` | 274 | 白名单 MOC 索引、`onStack` 防环递归、同节兄弟、500 节点预算 |
| | `mocScoring.ts` | 175 | `inMoc + query` 5 档分层打分（标题 > 备注 > 直接父小节 > 祖先 > 正文） |
| 检索与渲染 | `noteSearchTypes.ts` | 95 | `TagListResult` / `NoteFindResult` / `NoteFindHit` 类型定义 |
| | `noteSearchScoring.ts` | 324 | 同区共现防霸榜、多词 AND 0 命中部分词兜底、`relatedTo` 6 信号加权 |
| | `noteSearchMoc.ts` | 183 | `inMoc` 骨架模式、穿透搜索、`relatedTo + inMoc` 少于 3 条自动附骨架 |
| | `noteSearch.ts` | 315 | `listTags`、`findNotes` 7 种参数组合总编排 |
| | `noteSearchRender.ts` | 399 | 纯文本渲染与预算收口（含 `v0.6.2` `[总入口]` 去重与 0 条体检项显式输出） |

同步迁入对应 **8 组上游单测**至 `bri-src/src/test/`：
- `pageTags.test.ts`、`outlineListTree.test.ts`、`tagLint.test.ts`、`noteLinks.test.ts`、`mocIndex.test.ts`、`noteSearch.test.ts`、`noteSearchRender.test.ts`、`realGraph.notes.smoke.test.ts`。

**M1 关键验证**：
- `npm run typecheck` 通过（验证与既有 `bri-src/src/vscode/` 无任何类型冲突）；
- `npm test` 全部通过（重点验证 RikkaHub 独有的 `blockLine.ts` `splitLines` 去末尾空串行为与这 8 组单测 100% 兼容，无行号或断言冲突）。

---

### M2：CLI 适配层实现（`cli-i18n.ts`、`cli-assistant-files.ts`、`cli-note-commands.ts`、`cli.ts`）

1. **新建 `bri-src/cli-i18n.ts`（~135 行）**：
   - 从 `cli.ts` 迁出 `interpolate`、`installCliTranslator` 与 `CLI_ZH_MESSAGES`（同时导出 `CLI_ZH_MESSAGES` 供单测做自动漏键与参数名校验）；
   - 补齐 12 个新 core 模块用到的 67 条 key + `cli-note-commands.ts` 多图谱路由 4 条 key（合计 78 条，含原有 7 条路由文案）；
   - 将引导提示中的桌面端参数名改译为 CLI `--flag`（如 `--in-moc`、`--related-to`、`--tags`、`--tag-mode`、`--include-children`、`--moc-depth`、`--query`、`--limit`、`--graph`、`noteFind`）；
   - 保持「未命中 key 仍做 `{0}` 占位符插值直通返回」。
2. **新建 `bri-src/cli-assistant-files.ts`（~65 行）**：
   - `readAssistantOutlineFile(graphRoot, fileName)`：`isFile()` 校验 + `fs.readFileSync(..., 'utf8')` + 剥除可选 UTF-8 BOM `\uFEFF` + 缺失静默返回 `undefined`；
   - `loadAssistantTrees(graphRoot)`：精确传递 `tag-tree.md` 与 `moc-tree.md` 各自的解析选项。
3. **微调 `bri-src/cli-router.ts`（+2 行）与新建 `bri-src/cli-note-commands.ts`（~340 行）**：
   - `cli-router.ts`：将 `resolveScopedContexts` 参数放宽为泛型 `<T extends Pick<GraphContext, 'root' | 'canonicalPath' | 'canonicalKey' | 'displayName'>>(contexts: readonly T[], graphSelector?: string): T[]`，兼容既有 `GraphContext` 与新的轻量图谱目标；
   - `cli-note-commands.ts`：
     - `createNoteGraphTargets(roots)`：只计算 `root`、`canonicalPath`、`canonicalKey`、`displayName`、`excludeRoots`（0 次 stat、0 次读写 `index.json`）；
     - `loadFullForNoteSnapshot(target)`：以 `target.canonicalPath` 为基准调用 `walkMarkdown(target.canonicalPath, { excludeRoots: target.excludeRoots })`，以绝对路径 `path.join(target.canonicalPath, e.rel)` 填充 `GraphIndex`；
     - `normalizeSelectorPath(raw, scoped)`：先 `cleanRawPath` 剥引号；仅当 `path.isAbsolute(cleaned)` 时调用 `resolveCanonicalPath(cleaned)`（兼容 `/sdcard` ↔ `/storage/emulated/0`），并校验其必须落在至少一个 `scoped` 图谱内（否则直接报错提示检查 `--root` / `--graph`）；普通页名/相对路径保持原样；
     - `resolveCliNoteSelector(snapshot, selector)`：先调 `resolvePageSelector`，未命中且是不含路径分隔符的 `*.md` 缩写时，兼容 `pages/<name>`、`journals/<name>` 与去 `.md`（同库多候选时报错防误选）；
     - `formatSnapshotPath(target, absPath, isMulti)`：转为 `pages/xxx.md` 或 `[displayName] pages/xxx.md`；
     - `splitTagsValues(rawTags)`：支持重复 `--tags` 与 `,` / `，` / `;` 拆分，**不拆顿号 `、`**（若显式传入 `--tags` 但拆完为空数组则直接报错）；
     - `truncateOutput(text, maxChars)`：多段拼接后的总预算兜底；
     - `cmdTagList(args, targets)`：拒绝位置参数、校验 `--limit`（`[1, 200]`）与 `--max`（默认 `20000`），按 `scoped` 遍历构建快照（`--verbose` 时在 `stderr` 输出 `[图谱名] 已直读全库快照（N 篇笔记，Xms）`）并调用 `listTags` + `renderTagList` + `truncateOutput`；
     - `cmdNoteFind(args, targets)`：
       - 全空直接输出 usage 提示（不扫盘）；同时传 `--query` 与位置参数直接报错；同时传 `--no-content` 与 `--include-content=true` 直接报错；同时传 `--moc-depth` 与 `--max-moc-depth` 且值不同直接报错；
       - 严格校验 `--tag-mode`（仅 `all`/`any`）、`--limit`（`[1, 50]`）、`--moc-depth`（`[1, 5]`）、`--max`（默认 `20000`）；
       - 完整复刻 VS Code / Antigravity `v0.6.2` 的 `routeScopedTarget`（跨图谱 `relatedTo + inMoc` 拒绝、同图谱 `inMoc` 自动归属、同名冲突显式列 `--graph` 候选、未建页概念桥梁单/多库回退），**并在命中实体页时透传解析出的 `page.path` 给 `findNotes`**（彻底消除 `*.md` 缩写二级传递失效）；
       - 多图谱联合 `tags`/`query` 查询：各库以 `limit: 50` 执行，完整合并 `hits`、`totalHitCount`、`fallbackPartialHits`、`conceptHints`、`suggestedTags` 后按 `score` 降序重排再截取 `limit`；
       - 省略 `hideProperties` 让 Core 自动使用 30+ 项默认隐藏属性。
4. **更新 `bri-src/cli.ts`（~260 行）与 `bri-src/cli-query-commands.ts`（+1 行）**：
   - `cli.ts`：
     - 从 `cli-i18n.ts` 导入并重新导出 `installCliTranslator`（保持 `cliMulti.test.ts` 的 `import { installCliTranslator, parseArgs } from '../../cli'` 100% 兼容！）；
     - 在 `cli.ts` 定义 `export interface ParsedCliArgs extends CliArgs { tags: string[] }`（**零改动 `cli-multi.ts` 的 `CliArgs` 且完全向下兼容**），独立收集重复 `--tags`，确保 `--tags A --tags B` 不会互相覆盖；
     - `BOOLEAN_FLAGS` 新增 `issues`、`include-issues`、`include-children`、`no-content`、`include-content`；
     - `VALUE_FLAGS` 新增 `tags`、`tag-mode`、`related-to`、`in-moc`、`moc-depth`、`max-moc-depth`；对 `tags` / `tag-mode` / `related-to` / `in-moc` 的 `=` 空值直接报缺少值；
     - 未知参数校验增加 camelCase / 单数精准报错指路（`--inMoc`、`--relatedTo`、`--tagMode`、`--includeChildren`、`--includeIssues`、`--maxMocDepth`、`--includeContent`、`--tag`）；
     - `printHelp()` 补充 `tagList`、`noteFind` 用法与参数说明；
     - `main()` 在 `loadGraphContexts` **之前**为 `tagList` / `noteFind` 分流走 `createNoteGraphTargets(roots)`（避免冷缓存双倍解析与跨库多余 I/O），其余 8 条命令路径完全不变；
   - `cli-query-commands.ts`：`blockFind --outline` 折叠提示追加「若按具体小节名找深层正文，建议补传 `--outline-depth 3` 或顺手调一次 `blockFind --file ... --query "小节名"`」（对齐 `v0.6.2`）。

---

### M3：单元测试、构建产物与真实/双图谱端到端验证

1. **新建 `bri-src/src/test/cliNoteTools.test.ts`（~360 行）**，全面覆盖：
   - `parseArgs`：重复 `--tags`、含顿号 `喜剧、笑点` 不被拆、显式空标签 `--tags "   "`/`--tags ",,,"` 报错、布尔 flag（`--issues` / `--include-children` / `--no-content` / `--include-content=false`）不吞位置参数、`--no-content` 与 `--include-content=true` 冲突报错、`--moc-depth` 与 `--max-moc-depth` 冲突报错、`--query` 与位置参数同传报错、`--tags=`/`--in-moc=`/`--related-to=` 空值报错、`--tag-mode` 非法值拦截、camelCase 误用（`--inMoc` / `--relatedTo` / `--tagMode` / `--includeChildren` / `--includeIssues` / `--maxMocDepth` / `--includeContent` / `--tag`）精准报错；
   - **`cli-i18n` 自动化防漏键审计**：静态扫描 12 个新 core 模块 + `graphFileRouter.ts` + `cli-note-commands.ts` 全部 `t('...')` 字面量，断言 100% 覆盖在 `CLI_ZH_MESSAGES` 中，且译文不含未改译的 `#noteFind`、`graphRoot`、`inMoc`、`relatedTo`、`tagMode`、`includeChildren`、`maxMocDepth`；
   - **`SKILL.md` 与 `Skills/` 目录纯净性自动化守卫**：断言 `SKILL.md` frontmatter 满足 `SkillValidator.kt` 全部规则（`name === 'RikkaHub-block-reference-interpreter'`、`description` 非空且 ≤ 1024 字符、不含 `: ` 与 `\t`、文件不含 `\r`），且 `Skills/RikkaHub-block-reference-interpreter/` 下仅有允许的运行时文件；
   - `cli-assistant-files`：UTF-8 BOM 剥离、`tag-tree.md` 剥 `#`、`moc-tree.md` 单根自动推断 `indexPage`、缺失静默降级；
   - `index-store`：无 `pages/`/`journals/` 的非标准布局回退扫描时自动跳过 `outline-assistant/`；
   - `cmdTagList`：单图谱（含 `tag-tree.md` + `moc-tree.md` + `--issues`、`[总入口]` 去重、0 条健康项显式展示）、传位置参数拦截、无配置降级、多图谱分组、`--graph` 限定、`--max` 截断、**不读写 `index.json` 缓存验证**；
   - `cmdNoteFind`：
     - 全空参数直接返回 CLI usage（不扫盘）；
     - `inMoc` 骨架模式（含 `目录.md` 缩写）+ `inMoc + query` 穿透分层排序；
     - `tags`（重复传参、逗号拆分、含顿号保护、`--tag-mode any`、`--include-children` 展开）；
     - `relatedTo`（实体页 6 信号、`示例笔记.md` 缩写、未建页概念桥梁单/多库反链、空占位页与短页概念桥梁置顶引用、绝对路径含 symlink/别名归属、**绝对路径指向未加载第三目录报错拦截**）；
     - 多图谱隔离（`relatedTo + inMoc` 显式跨图谱拒绝、同图谱自动消歧、同名实体页/目录页冲突提示 `--graph`）；
     - 多图谱联合 `query`/`tags`：合并 `hits`、`totalHitCount`、`fallbackPartialHits`、`conceptHints`、`suggestedTags` 并按总分降序重排再按 `--limit` 截取，输出带 `[displayName]` 前缀。
2. **严格按顺序执行类型检查、测试与构建**：
   ```powershell
   # 1. 双 tsconfig 类型检查
   npm run typecheck
   npx tsc -p tsconfig.cli.json --noEmit

   # 2. 跑全部单元测试（预计 47 个测试文件，~670+ 用例全绿）
   npm test

   # 3. 用 esbuild 构建单文件 CJS 产物（--target=node18）
   ./node_modules/.bin/esbuild cli.ts --bundle `
     --outfile=../Skills/RikkaHub-block-reference-interpreter/scripts/bri.js `
     --format=cjs --platform=node --target=node18 --external:vscode

   # 4. 语法检查 + LF 字节检查（0 个 \r）
   node --check ../Skills/RikkaHub-block-reference-interpreter/scripts/bri.js
   ```
3. **真实笔记库（只读）+ 双图谱沙盒端到端 CLI 实测**：
   - 在真实笔记库 `d:\扁舟听雨工作室\网文创作理论` 实跑：
     - `bri tagList --issues --root "d:\扁舟听雨工作室\网文创作理论"`（验证 105 标签 + 54 目录页 + 无重复 `[总入口]` + 0 条项显式输出 + 耗时记录）
     - `bri noteFind --in-moc "谍战" --query "审讯" --root "..."`
     - `bri noteFind --tags "人物" --include-children --limit 20 --root "..."`
     - `bri noteFind --related-to "挑逗、撩拨" --root "..."` 与 `bri noteFind --related-to "勇敢" --root "..."`
     - `bri noteFind --query "欲扬先抑 爽感" --root "..."`
     - `bri blockFind --file "pages/傲娇.md" --outline --root "..."`（验证深层标题折叠提示更新）
   - 在双图谱沙盒（临时目录，放 `d:\Projects\Intermediate Products\` 用完可清）实跑：
     - 双库 `tagList`、`noteFind --query` 合并排序、同名页冲突报错、`relatedTo + inMoc` 跨库拒绝、概念桥梁双库回退、回归既有 8 条命令零破坏。

---

### M4：文档更新与纯净性核查（不含发版）

1. **更新 `Skills/RikkaHub-block-reference-interpreter/SKILL.md`**：
   - 保持 `version: "0.5.8"` 不变（**等用户确认发版后再升 `0.6.2`**）；
   - 更新 `description` 覆盖跨笔记检索、标签树、目录页、概念桥梁触发词，**严格校验 ≤ 1024 字符、无 `: `（冒号+空格）、无 Tab**；
   - 在「索引范围」补写 `outline-assistant/` 说明（只读配置大纲，不作为普通笔记索引）与 `pages/` 平铺无主题子目录说明；
   - 在「命令」总表、`标准调用链` 新增 `tagList` 与 `noteFind`（3 步漏斗：`tagList`/`noteFind` → `blockFind --outline` → `blockRef --start/--end`）；
   - 新增「跨笔记检索」专节：命令示例、中文多词空格拆分（严格 AND，切勿拼同义词）、重复 `--tags` 与含顿号保护、概念桥梁三类定义、多图谱 `--graph` 隔离与收口原则（不要为核实逐篇读正文或切回 `grep` 扫全库）；
   - 在「读一篇笔记 → 第一步：看目录」补充 `v0.6.2` 长笔记深层同名小节折叠提醒（`--outline-depth 3` 或 `blockFind --file ... --query "小节名"`）。
2. **更新仓库根 `README.md` 与 `AGENTS.md`**：
   - `README.md`：更新目录结构（新增 3 个 CLI 模块）、`tagList` / `noteFind` 用法示例、最新测试数与产物体积；
   - `AGENTS.md`：更新源码拆分表、`tsconfig.cli.json` 说明、新增 `tagList` / `noteFind` 验收清单项与最新测试数/产物体积/md5。
3. **同步更新 `d:\Coding\System-Prompt\` 下两份 RikkaHub 提示词**（按用户确认纳入 M4）：
   - `RikkaHub-网文理论大师.md`：
     - §4.1 目录结构补充 `outline-assistant/`（只读配置大纲，由 `tagList`/`noteFind` 读取），§4.2 明确不直接读/改它，§4.6 写入限制加入 `outline-assistant/`（除非用户明确要求调整配置树）；
     - §4.3 命令表与硬性规则新增 `tagList` / `noteFind` 示例及 `blockFind --outline` 长笔记防漏深层小节提示；
     - §4.4 检索策略升级为 3 步漏斗（`tagList`/`noteFind` → `blockFind --outline` → `blockRef --start/--end`），明确区分 `noteFind` 与 `blockFind --query`，补充多词空格严格 AND（禁拼同义词）、`pages/` 平铺无主题子目录及收口原则；
   - `RikkaHub-网文开车词汇大师.md`：
     - §4.1 目录结构补充 `outline-assistant/`；
     - §4.2 **严格守住「只看《开车》目录里的笔记」硬性范围限制**，仅允许用 `bri noteFind --in-moc "开车"` 查看骨架或在《开车》目录树内检索，**明令禁止不带 `--in-moc "开车"` 做全库 `noteFind` / `tagList` 乱扫**；
     - §4.3 同步 `blockFind --outline` 长笔记深层小节防漏提示。
4. **纯净性与编码核查**：
   - 确认 `Skills/RikkaHub-block-reference-interpreter/` 内**仅**含 `SKILL.md`、`references/grammar.md`、`scripts/bri.js` 三个文件；
   - 字节级校验 `bri.js`、`SKILL.md`、`bootstrap.sh` 均不含 CR（`0x0D`）且无 UTF-8 乱码；
   - 还原若被 `npm install` 误改的 `bri-src/package-lock.json`；
   - **停下来向用户汇报**：改动清单、实测结果与耗时、手机端 `/skills/` 同步与真机测试步骤、建议版本号 `0.6.2` 与 CHANGELOG 草稿（**绝不擅自改版本号、提交、打 tag 或 push**）。

---

## 六、手机端运行时同步提醒（代码验证通过后由用户在手机端执行）

1. 将更新后的 `Skills/RikkaHub-block-reference-interpreter/` 同步覆盖至 RikkaHub 全局技能目录 `/skills/RikkaHub-block-reference-interpreter/`，并确认 `chmod +x /skills/RikkaHub-block-reference-interpreter/scripts/bri.js`（旧工作区已有 Node 18+，无需重跑 `bootstrap.sh`）。
2. 在 RikkaHub App 中将更新后的 `RikkaHub-网文理论大师.md` / `RikkaHub-网文开车词汇大师.md` 同步到对应助手的系统提示词配置中。

---

## 七、主要风险与应对措施

| 风险 | 应对措施 |
|---|---|
| `loadFull` 传相对路径导致 `buildGraphLinkSnapshot` / `resolvePageSelector` 失效 | 独立实现 `loadFullForNoteSnapshot(ctx)`，以 `ctx.canonicalPath` 构造绝对路径 key，不碰原 `loadFull` |
| 手机端 AI 照着 core 英文/VS Code 译文里的 `inMoc`/`graphRoot`/`#noteFind` 传错 CLI 参数 | 新建 `cli-i18n.ts` 将引导文案精准改译为 CLI `--flag`，同时在 `parseArgs` 拦截高频 camelCase 误用并精准指路 |
| Android `/sdcard` 与 `/storage/emulated/0` 别名导致绝对路径 `--related-to` / `--in-moc` 匹配失败 | 绝对路径选择器先走 `resolveCanonicalPath`，与 `ctx.canonicalPath` 基准完全对齐 |
| 含中文顿号的标签（如 `喜剧、笑点`）被 `--tags` 误拆 | `--tags` 仅支持重复传参与 `,`/`，`/`;` 拆分，绝不按 `、` 拆分 |
| `SKILL.md` frontmatter 违反 `SkillValidator.kt` 导致手机端 Skill 消失 | 修改后自动脚本校验 `name`、`description` ≤ 1024 字符、无 `: `、无 Tab、纯 LF |
| Windows 下构建的 `bri.js` 带上 `\r` 导致手机端 Linux 启动报 `'node\r'` | `.gitattributes` 锁定 LF + M3/M4 字节级检查 0 个 `0x0D` |
| 误改 `blockLine.ts` 导致行号回归 | 零修改 `blockLine.ts`，并跑全套 `blockParser.test.ts` + 8 组新单测验证兼容 |
| `tsconfig.json` `rootDir: "src"` 报错 | 新增测试 `cliNoteTools.test.ts` 同步加到 `tsconfig.json` 的 `exclude` 与 `tsconfig.cli.json` 的 `include` |
| 新功能撑破 400/600 行文件红线 | 全部新逻辑独立建 `cli-i18n.ts` / `cli-assistant-files.ts` / `cli-note-commands.ts` / `cliNoteTools.test.ts`，零追加 `cli-multi.ts` / `cliMulti.test.ts` / `cli-query-commands.ts` |
| `main()` 统一跑 `loadGraphContexts` 导致冷缓存/超 TTL 时 `tagList`/`noteFind` 解析两遍整库 | `main()` 中为 `tagList`/`noteFind` 分流走轻量 `createNoteGraphTargets`（0 次 stat、0 次写 `index.json`），只对 `--graph` 目标库解析 1 遍 |
| `resolvePageSelector` 对带 `.md` 但省略 `pages/` 的短名（如 `"傲娇.md"`）返回未找到；外层兼容后若原样透传给 `findNotes` 仍会在内层二次失效 | `cli-note-commands.ts` 封装 `resolveCliNoteSelector` 兼容 `*.md` 缩写，并在 `routeScopedTarget` 命中后把规范化的 `page.path` 透传给 `findNotes`（内层 100% 命中且标题仍用 `page.pageName`）；绝对路径先 `cleanRawPath` 再 `isPathWithinRoot` 校验归属 |
| `CliArgs` 定义在已超 400 行的 `cli-multi.ts` 导致改类型违背零改动承诺 | 在 `cli.ts` 定义 `ParsedCliArgs extends CliArgs { tags: string[] }`，保持 `cli-multi.ts` 严格零改动 |
| `noteFind` 多图谱合并漏掉 `fallbackPartialHits` / `conceptHints` / `suggestedTags` / `totalHitCount` 或多段拼接突破 `--max` | 单库 `limit: 50` 完整合并上述 5 项，经 `pathOwner` 非空保护 + `truncateOutput` 总预算兜底 |
| `cli-i18n.ts` 漏翻某条 core `t()` 文案或残留 VS Code 参数名 | 在 `cliNoteTools.test.ts` 加静态扫描断言，自动锁死 100% 键覆盖且零残留桌面端参数名 |
| `RikkaHub-网文开车词汇大师.md` 被误导成全库 `noteFind` 破坏「只看《开车》目录」纪律 | 仅开放 `noteFind --in-moc "开车"`，明令禁止不带 `--in-moc "开车"` 跨库/全库检索 |
| `bri-src/src/core/` 12 个新模块是否存在 Node 18 不兼容 API 或缺失符号 | 已实测校验：11 个既有 core 依赖模块全部符号 0 缺失、8 组新测试 0 非 core 依赖、0 个 Node 20+ 专属 API |
