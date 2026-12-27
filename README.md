# RikkaHub-block-reference-interpreter

手机端块引用解读与跨笔记检索工具。把 Tine / Logseq 笔记里的 `((uuid))` 块引用展开成真实内容，并提供受控标签树、白名单目录树与三类概念桥梁检索，供 RikkaHub 里的 AI 真正读懂你的笔记库。

这是 [block-reference-interpreter](https://github.com/Louis-15/block-reference-interpreter)（VS Code 插件）的手机端版本。

| 项目 | 说明 |
|---|---|
| 运行形态 | 单文件 CJS CLI（`scripts/bri.js`）+ RikkaHub Skill（`SKILL.md`） |
| 适用软件 | Tine、Logseq 及使用相同块引用语法的 Markdown 大纲笔记库 |
| 运行环境 | Node.js 18+（跑单元测试需 Node 20+） |
| 数据安全 | 全部 10 个 CLI 命令均为**只读**（不修改、不新建任何笔记）；索引默认只存位置不存正文，独立缓存在 `~/.cache/bri/graphs/` |
| 当前版本 | `0.6.3`（已完整对齐上游 `v0.6.3` 跨笔记检索、骨架提示与真机实测修复） |
| 许可证 | MIT |

---

## 核心功能

### 块引用展开与按需精读
- 完整解析 `((uuid))` 与 `{{embed ((uuid))}}`（兼容中文输入法全角 `（（ ））` 与带空格变体），展开目标块正文与下级子块。
- **先看目录再精读**：`blockFind --outline` 输出每节的 `起始行–结束行` 与引用数（父章节包含子章节）；再用 `blockRef --file --start/--end` 只读需要的章节，范围内引用自动就地展开，避免整篇 `blockNote` 撑爆上下文。
- 针对超长笔记自动折叠深层标题，并提示补传 `--outline-depth 3`（或 4）或配合 `blockFind --file ... --query "小节名"`，防止漏掉深层同名小节。
- `blockNote --summary` 可快速扫览整篇引用了哪些块、各自多少子块与字符数，通常远低于输出上限。

### 反向链接、校验与安全建 ID
- `blockBacklinks` 按文件列出所有引用了指定 UUID 的位置与祖先章节路径（`›` 分隔），多图谱下会同时列出有定义或有引用的图谱。
- `blockCheck` 审计悬空引用、重复 UUID、`id::` 位置错误、畸形 `((...))` 以及引用前缺空格问题；多图谱下附带 `crossGraphHints`（`lineNumber` 为 1-based 行号）。
- `blockNewId` 生成 1–20 个唯一 UUID v4 块 ID、`id::` 属性行与引用模板，并跨全部已加载图谱与同批联合查重。

### 跨笔记检索、标签树与概念桥梁（对齐上游 `v0.6.2`）
- **`tagList`**：一次返回受控标签大纲（含有效覆盖数与同名主题页状态）和已登记目录页（MOC）大纲；加 `--issues` 可同步体检 `tag-tree.md` 与 `moc-tree.md`（0 条健康项也显式输出，`[总入口]` 不重复）。
- **`noteFind`**：支持按前言区 `--tags`（含子孙展开、重复传参、保护含中文顿号 `、` 的合法标签）、白名单 `--in-moc` 目录树骨架与穿透搜索、`--related-to`（互链 / 跨页块引用 / 同节兄弟 / 共享标签 / 共享概念桥梁 6 信号加权）以及 `--query`（空格分隔短词，严格 AND + 同区共现排序）。
- **轻量直读零双倍解析**：`tagList` / `noteFind` 不依赖 `index.json`，直接构建绝对路径快照（多库指定 `--graph` 时对他库 0 I/O），且绝不改动旧 `loadFull()` 路径契约。

### 多图谱并行管理与 Android 兼容
- 支持重复 `--root`、`--roots`（逗号/分号/换行分隔）或环境变量 `BRI_ROOT` / `BRI_ROOTS` 并行管理多个笔记库（含逗号目录名请用重复 `--root`）。
- 基于 `realpath` 去重，在 Termux 等存在软链接的环境里自动合并 `/sdcard/...` 与 `/storage/emulated/0/...` 别名（RikkaHub proot 容器内可能未挂载 `/sdcard`，绝对路径建议统一使用 `/storage/emulated/0`），并拦截指向未加载第三目录的绝对路径。
- 跨图谱结果自动带 `[图谱名]` 前缀，同名文件夹自动附带父目录消歧；严格隔离单图谱边界，拒绝跨库渲染与跨库 `relatedTo + inMoc` 查询，避免产生死链。
- 默认按图谱独立缓存于 `~/.cache/bri/graphs/<hash>.json`；显式传 `--cache <file>` 时，单图谱直接读写 `<file>`，多图谱自动派生 `<name>-<hash>.json`。

### 手机端运行时保障
- 全部运行时文件（`bri.js`、`SKILL.md`、`bootstrap.sh`）通过 `.gitattributes` 与字节级校验统一锁定为 **LF 换行符**，避免手机端 Linux 报 `'node\r'`。
- 内置轻量中文路由与跨笔记译文表（`cli-i18n.ts`，79 条必需键），将所有面向 AI 的引导文案精准改译为 CLI `--kebab-case` 参数，并在 `parseArgs` 中主动拦截 `--inMoc`、`--relatedTo`、`--graphRoot`、`--tag` 等误用。

---

## 10 个 CLI 命令一览

以下用 `bri` 代指 `node /skills/RikkaHub-block-reference-interpreter/scripts/bri.js`（所有命令均只读）：

| 命令 | 作用 |
|---|---|
| `bri index` | 重建索引（多图谱输出汇总与明细） |
| `bri stats` | 查看索引与笔记库统计（验证 `--root` 是否为真笔记库） |
| `bri tagList [--issues]` | 列出受控标签大纲与已登记目录页（MOC）大纲；`--issues` 同步体检配置树 |
| `bri noteFind [参数]` | 跨笔记检索：支持 `--in-moc`、`--related-to`、`--tags`（`--tag-mode` / `--include-children`）、`--query`、`--moc-depth`、`--no-content` |
| `bri blockRef <uuid...>` | 按 UUID 读取目标块及其子块（`--compact` / `--depth N` / `--max N`） |
| `bri blockRef --file X --start N --end M` | 按行范围精读某一节，范围内块引用自动就地展开 |
| `bri blockNote <文件>` | 整篇展开块引用（`--max N`）；加 `--summary` 输出不展开的引用规模摘要 |
| `bri blockBacklinks <uuid>` | 查询哪些笔记与章节引用了该块 UUID（带 `›` 层级路径） |
| `bri blockFind` | 按 `--query` 搜块、配 `--file --outline [--outline-depth N]` 看目录，或配 `--file --headings --level N` 列标题 |
| `bri blockCheck <文件>` | 审计悬空引用、重复 UUID、`id::` 位置错误、畸形引用与引用前缺空格问题 |
| `bri blockNewId [--count N]` | 生成 1–20 个唯一 UUID v4 块 ID、`id::` 属性行与引用模板（跨库查重） |

> 与 VS Code 版 10 个 AI 工具的对应关系：VS Code 版另有规划写入补丁的 `#blockLink` / `#blockMakeRef`（因手机端无编辑器 diff 审阅器，改笔记流程由系统提示词里的「备份 → `ask_user` 汇报 → `workspace_edit_file` → `blockCheck`」四步替代），CLI 版额外提供 `index` / `stats` 维护命令。

### 可选配置：标签树与目录树（`outline-assistant/`）

如果你希望 `tagList` 和 `noteFind` 理解笔记库的标签层级与多级目录页，可在笔记库根目录新建可选文件夹 `outline-assistant/`（CLI 只读、默认跳过普通笔记索引；读取时自动剥除 UTF-8 BOM；不配置也能正常降级使用）：

- `outline-assistant/tag-tree.md`：纯 `- ` 缩进的受控标签层级表（支持多父标签）。
- `outline-assistant/moc-tree.md`：纯 `- ` 缩进的目录页（MOC）白名单，首行可用 `index:: <总入口页名>` 声明总入口：

```markdown
index:: 索引

- 索引
  - 事业线
  - 爱情线
  - 人物
    - 人设标签
```

---

## 目录结构

```
.
├── .gitattributes                           统一锁定 LF 换行符（防手机端报错）
├── AGENTS.md                                开发文档（改代码前必读）
├── bootstrap.sh                             工作区环境初始化脚本（新工作区跑一次，支持多库与含空格路径）
├── docs/                                    开发与移植计划文档（不进入 Skills/ 目录）
├── bri-src/                                 TypeScript 源码（本地多图谱 CLI 层 + 核心逻辑）
│   ├── cli.ts                               CLI 入口、严格参数解析与命令分发
│   ├── cli-i18n.ts                          轻量中文译文表（CLI --flag 适配，79 条运行必需键）
│   ├── cli-assistant-files.ts               outline-assistant/{tag-tree,moc-tree}.md 只读加载（剥 BOM）
│   ├── cli-multi.ts                         多图谱上下文、根目录去重与独立缓存路径
│   ├── cli-router.ts                        --graph 选择器、文件路由适配与跨库提示
│   ├── cli-read-commands.ts                 blockRef / blockNote 命令
│   ├── cli-query-commands.ts                index / stats / blockBacklinks / blockFind / blockCheck / blockNewId 命令
│   ├── cli-note-commands.ts                 tagList / noteFind 命令（轻量直读快照、多图谱隔离与合并重排）
│   ├── index-store.ts                       索引读写与完整性/原型安全校验（跳过 outline-assistant/）
│   ├── tsconfig.cli.json                    CLI 全链路类型检查配置
│   └── src/core/                            上游核心逻辑（含 v0.6.2 跨笔记检索 12 模块）
└── Skills/
    └── RikkaHub-block-reference-interpreter/ 纯 skill 目录，只放运行时需要的东西
        ├── SKILL.md                        技能说明与命令参考（受 SkillValidator.kt frontmatter 硬约束）
        ├── references/grammar.md           Tine / Logseq 块语法细则
        └── scripts/bri.js                  CLI 产物（由 bri-src/ 构建，不要手改）
```

`Skills/RikkaHub-block-reference-interpreter/` 会被整体复制到 RikkaHub 的 `/skills/` 下加载，所以里面**不能放开发文档、测试脚本或临时文件**。

---

## 安装与环境准备

### 第一步：把 skill 复制到 App 的全局技能目录

```bash
cp -a Skills/RikkaHub-block-reference-interpreter /skills/
chmod +x /skills/RikkaHub-block-reference-interpreter/scripts/bri.js
```

`/skills/` 是 RikkaHub 的全局技能目录（`files/skills/`），**跨工作区共享**，装一次就够了。

### 第二步：给工作区装运行环境

```bash
bash bootstrap.sh
```

**这一步不能省。** skill 文件是全局的，但 Node 不是——RikkaHub 的每个工作区有独立 rootfs
（`workspaces/<uuid>/linux/`），`apt` 装的东西不跨工作区共享。新建工作区后 skill 代码还在、
笔记库还在，但 Node 没了，`bri.js` 就跑不起来。

`bootstrap.sh` 做的事：

1. 检查并安装 `nodejs`（`bri.js` 必需）、`curl`、`git`
2. 验证版本
3. 检查 `/skills/RikkaHub-block-reference-interpreter/scripts/bri.js` 是否就位
4. 探测挂载进来的笔记库，跑一次 `bri stats` 验证

脚本是**幂等**的，重复跑不会出问题。依赖已齐时会跳过安装直接验证。

如果脚本不在手边，手动等价命令是：

```bash
apt-get update && apt-get install -y --no-install-recommends nodejs curl git
node /skills/RikkaHub-block-reference-interpreter/scripts/bri.js stats --root "<笔记库根目录>"
```

### 什么情况下需要重跑

| 场景 | 需要重跑吗 |
|---|---|
| 新建工作区 | ✅ 需要（rootfs 是全新的） |
| 换 rootfs 镜像 / 重装系统 | ✅ 需要（`linux/` 会被整个删掉重建） |
| 同一个工作区重启 App | ❌ 不需要 |
| 更新 skill 文件 | ❌ 不需要（只重做第一步） |

---

## 构建与测试

```bash
cd bri-src
npm install --no-save --no-audit --no-fund
npm test           # 631 个单元测试（47 个测试文件）
npm run typecheck  # 校验 src/
npx tsc -p tsconfig.cli.json --noEmit  # 校验 CLI 全链路与 index-store.ts
./node_modules/.bin/esbuild cli.ts --bundle \
  --outfile=../Skills/RikkaHub-block-reference-interpreter/scripts/bri.js \
  --format=cjs --platform=node --target=node18 --external:vscode
```

产物 6974 行 / 255099 字节（md5 `2ba642e6303ec64add04d9a63fd5330a`）。**不要手改 `bri.js`**，改了下次构建就丢。

⚠️ `npm test` 需要 **Node 20+**（`vitest` 依赖 `node:util` 的 `styleText`，Node 18 没有）。
如果系统 Node 是 18，装一份便携版：

```bash
curl -sSL -o /tmp/node20.tar.xz https://nodejs.org/dist/v20.20.2/node-v20.20.2-linux-arm64.tar.xz
tar xf /tmp/node20.tar.xz -C /tmp
mv /tmp/node20.20.2-linux-arm64 /workspace/node20
export PATH=/workspace/node20/bin:$PATH
```

`bri.js` 本身只要求 Node 18+，Node 20 只是跑测试用的。

---

## 用法（单图谱 & 多图谱）

```bash
B="node /skills/RikkaHub-block-reference-interpreter/scripts/bri.js"

# 1. 验证笔记库与查看地图
$B stats --root "<笔记库根目录>"
$B tagList --issues --root "<笔记库根目录>"

# 2. 跨笔记检索（3 步漏斗第 1 步：缩圈）
$B noteFind --in-moc "谍战" --root "<笔记库根目录>"
$B noteFind --in-moc "谍战" --query "审讯" --moc-depth 3 --root "<笔记库根目录>"
$B noteFind --tags "人物" --include-children --limit 20 --root "<笔记库根目录>"
$B noteFind --tags "人物" --tags "喜剧、笑点" --root "<笔记库根目录>"
$B noteFind --related-to "傲娇.md" --root "<笔记库根目录>"
$B noteFind --query "欲扬先抑 爽感" --root "<笔记库根目录>"

# 3. 看目录 → 按行精读（3 步漏斗第 2、3 步）
$B blockFind --file "pages/某笔记.md" --outline --root "<笔记库根目录>"
$B blockRef --file "pages/某笔记.md" --start 30 --end 41 --root "<笔记库根目录>"

# 多图谱（支持重复 --root、--roots 或环境变量 BRI_ROOTS）
$B stats --root "<库A>" --root "<库B>"
$B tagList --root "<库A>" --root "<库B>"
$B noteFind --query "欲扬先抑 爽感" --root "<库A>" --root "<库B>"
$B blockFind --query "关键词" --roots "<库A>,<库B>"
$B blockFind --file "大纲.md" --outline --graph "<库A名>" --root "<库A>" --root "<库B>"
```

笔记库路径不写死在 skill 里，由系统提示词指定或环境变量 `BRI_ROOT` / `BRI_ROOTS` 提供。默认缓存按图谱独立存放在 `~/.cache/bri/graphs/<hash>.json`。详见 [SKILL.md](Skills/RikkaHub-block-reference-interpreter/SKILL.md)。

---

## 常见问题

- **为什么不要一上来跑 `blockNote` 整篇展开？**：整篇展开后体积平均是原文的 2.5 倍，长笔记极易顶满输出上限；推荐走 3 步漏斗（`tagList`/`noteFind` → `blockFind --outline` → `blockRef --start/--end`），确实需要全貌时再用 `blockNote`。
- **传入 `--inMoc`、`--relatedTo`、`--graphRoot` 报错怎么办？**：CLI 参数一律使用 kebab-case（`--in-moc`、`--related-to`、`--graph`、`--tags`、`--tag-mode`、`--include-children`、`--moc-depth`、`--no-content`、`--issues`），解析器会主动拦截 VS Code 版的 camelCase 参数并给出准确提示。
- **没有创建 `outline-assistant/` 还能用 `tagList` 和 `noteFind` 吗？**：可以。缺失时自动静默降级：`tagList` 仍按现有 `tags::` 统计，`noteFind --in-moc` 支持传任意笔记名做单层查阅，`--query` / `--tags` / `--related-to` 均正常可用。
- **写进笔记的引用在 Tine / Logseq 里没有渲染**：Tine / Logseq 要求 `((uuid))` 与 `{{embed` 位于行首或空格之后。例如应写 `- 参考： ((uuid))`，而不是紧贴冒号的 `- 参考：((uuid))`。
- **多库下遇到同名文件或跨库报错**：同名相对路径 / 同名实体页 / 同名目录页冲突时，按提示补传 `--graph <名称或路径>` 或绝对路径消歧；跨图谱 `--related-to` + `--in-moc` 会被拒绝以防止产生误导结果。
- **手机端启动报 `env: 'node\r': No such file or directory`**：说明文件被转换成了 CRLF；本项目用 `.gitattributes` 锁定了 LF，请重新从仓库同步纯 LF 版本。
- **`bri.js` 会修改我的笔记吗？**：不会。所有命令均为只读操作；写笔记时请遵循对应系统提示词中的「备份 → 汇报批准 → 编辑 → `blockCheck` 校验」流程。

---

## 与上游的关系

`bri.js` 由本仓库 `bri-src/` 用 `esbuild` 构建。`bri-src/` 基于上游源码，叠加本地多图谱与跨笔记检索 CLI 适配层（`cli.ts`、`cli-i18n.ts`、`cli-assistant-files.ts`、`cli-multi.ts`、`cli-router.ts`、`cli-read-commands.ts`、`cli-query-commands.ts`、`cli-note-commands.ts`、`index-store.ts`；上游只有 VS Code 插件入口，没有 CLI 层）。

本地相对上游的改动与保留修复记录在 [AGENTS.md](AGENTS.md) 的 §0.0.1 与 §11。

## 版本

`SKILL.md` 的 frontmatter 里有 `version` 字段，用于跟踪发版版本（当前为 `0.6.3`，已对齐上游 `v0.6.3` 跨笔记检索能力与手机端真机实测修复）。
