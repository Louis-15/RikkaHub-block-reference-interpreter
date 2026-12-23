# RikkaHub-block-reference-interpreter

手机端块引用解读工具。把 Tine / Logseq 笔记里的 `((uuid))` 块引用展开成真实内容，供 RikkaHub 里的 AI 读笔记。

这是 [block-reference-interpreter](https://github.com/Louis-15/block-reference-interpreter)（VS Code 插件）的手机端版本，基线 **v0.5.8**。

## 目录结构

```
.
├── .gitattributes                           统一锁定 LF 换行符（防手机端报错）
├── AGENTS.md                                开发文档（改代码前必读）
├── bootstrap.sh                             工作区环境初始化脚本（新工作区跑一次，支持多库与含空格路径）
├── bri-src/                                 TypeScript 源码（上游 v0.5.8 + 本地多图谱 CLI 层）
│   ├── cli.ts                               CLI 入口、严格参数解析与轻量中文路由文案
│   ├── cli-multi.ts                         多图谱上下文、根目录去重与独立缓存路径
│   ├── cli-router.ts                        --graph 选择器、文件路由适配与跨库提示
│   ├── cli-read-commands.ts                 blockRef / blockNote 命令
│   ├── cli-query-commands.ts                index / stats / blockBacklinks / blockFind / blockCheck / blockNewId 命令
│   ├── index-store.ts                       索引读写与完整性/原型安全校验
│   ├── tsconfig.cli.json                    CLI 全链路类型检查配置
│   └── src/core/                            上游核心逻辑 + 移植的 multiGraph / graphFileRouter
└── Skills/
    └── RikkaHub-block-reference-interpreter/ 纯 skill 目录，只放运行时需要的东西
        ├── SKILL.md                        技能说明与命令参考
        ├── references/grammar.md           Tine / Logseq 块语法细则
        └── scripts/bri.js                  CLI 产物（由 bri-src/ 构建，不要手改）
```

`Skills/RikkaHub-block-reference-interpreter/` 会被整体复制到 RikkaHub 的 `/skills/` 下加载，所以里面**不能放开发文档、测试脚本或临时文件**。

系统提示词（RikkaHub 手机端、VS Code、Antigravity 等各 Agent 的）已迁至独立仓库
[Louis-15/System-Prompt](https://github.com/Louis-15/System-Prompt)。
改动本仓库的 skill / CLI 行为时，如果影响到 AI 的调用方式（命令、路径约定、流程规则等），
需要同步修改那边对应的系统提示词。

## 构建与测试

```bash
cd bri-src
npm install --no-save --no-audit --no-fund
npm test           # 588 个单元测试（38 个测试文件）
npm run typecheck  # 校验 src/
npx tsc -p tsconfig.cli.json --noEmit  # 校验 CLI 全链路与 index-store.ts
./node_modules/.bin/esbuild cli.ts --bundle \
  --outfile=../Skills/RikkaHub-block-reference-interpreter/scripts/bri.js \
  --format=cjs --platform=node --target=node18 --external:vscode
```

产物 4130 行 / 143331 字节（md5 `7f609a769d5891fbde299d328c8d5a40`）。**不要手改 `bri.js`**，改了下次构建就丢。

⚠️ `npm test` 需要 **Node 20+**（`vitest` 依赖 `node:util` 的 `styleText`，Node 18 没有）。
如果系统 Node 是 18，装一份便携版：

```bash
curl -sSL -o /tmp/node20.tar.xz https://nodejs.org/dist/v20.20.2/node-v20.20.2-linux-arm64.tar.xz
tar xf /tmp/node20.tar.xz -C /tmp
mv /tmp/node-v20.20.2-linux-arm64 /workspace/node20
export PATH=/workspace/node20/bin:$PATH
```

`bri.js` 本身只要求 Node 18+，Node 20 只是跑测试用的。

## 安装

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

## 用法（单图谱 & 多图谱）

```bash
B="node /skills/RikkaHub-block-reference-interpreter/scripts/bri.js"

# 单图谱
$B stats --root "<笔记库根目录>"
$B blockFind --file "pages/某笔记.md" --outline --root "<笔记库根目录>"
$B blockRef --file "pages/某笔记.md" --start 30 --end 41 --root "<笔记库根目录>"

# 多图谱（支持重复 --root、--roots 或环境变量 BRI_ROOTS）
$B stats --root "<库A>" --root "<库B>"
$B blockFind --query "关键词" --roots "<库A>,<库B>"
$B blockFind --file "大纲.md" --outline --graph "<库A名>" --root "<库A>" --root "<库B>"
```

笔记库路径不写死在 skill 里，由系统提示词指定或环境变量 `BRI_ROOT` / `BRI_ROOTS` 提供。默认缓存按图谱独立存放在 `~/.cache/bri/graphs/<hash>.json`。详见 `SKILL.md`。

## 与上游的关系

`bri.js` 由本仓库 `bri-src/` 用 esbuild 构建。`bri-src/` 是上游 v0.5.8 的完整源码，
加上两个本地私有文件 `cli.ts` 与 `index-store.ts`（上游只有 VS Code 插件入口，没有 CLI 层）。

本地相对上游的改动记录在 `AGENTS.md` 的 §0.0.1。

## 版本

`SKILL.md` 的 frontmatter 里有 `version` 字段，与上游 VS Code 插件版本号保持一致。
