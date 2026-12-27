#!/usr/bin/env node
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// cli.ts
var cli_exports = {};
__export(cli_exports, {
  installCliTranslator: () => installCliTranslator,
  parseArgs: () => parseArgs
});
module.exports = __toCommonJS(cli_exports);

// cli-multi.ts
var fs2 = __toESM(require("node:fs"));
var path4 = __toESM(require("node:path"));

// src/core/blockLine.ts
var HORIZONTAL_RULE_REGEX = /^[ \t]*(?:-[ \t]*){3,}$/;
var SOURCE_BLOCK_LINE_REGEX = /^([ \t]*)-(?:[ \t]+(.*)|[ \t]*)$/;
function measureIndentColumns(value, tabSize = 4) {
  let columns = 0;
  for (const char of value) {
    if (char === "	") {
      const toNextStop = tabSize - columns % tabSize;
      columns += toNextStop === 0 ? tabSize : toNextStop;
      continue;
    }
    columns += 1;
  }
  return columns;
}
function parseSourceBlockLine(line) {
  if (HORIZONTAL_RULE_REGEX.test(line)) {
    return null;
  }
  const match = line.match(SOURCE_BLOCK_LINE_REGEX);
  if (!match) {
    return null;
  }
  return {
    leadingWhitespace: match[1] ?? "",
    content: match[2] ?? ""
  };
}
function isSourceBlockLine(line) {
  return parseSourceBlockLine(line) !== null;
}
var ATX_HEADING_REGEX = /^#{1,6}(?:[ \t]+|$)/;
function isAtxHeadingLine(line) {
  return ATX_HEADING_REGEX.test(line);
}
function splitLines(content) {
  const lines = content.split("\n").map((line) => line.endsWith("\r") ? line.slice(0, -1) : line);
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  const first = lines[0];
  if (first !== void 0 && first.charCodeAt(0) === 65279) {
    lines[0] = first.slice(1);
  }
  return lines;
}
function lineIndentColumns(line, tabSize = 4) {
  const match = line.match(/^[ \t]*/);
  return match ? measureIndentColumns(match[0], tabSize) : 0;
}
function isBlankLine(line) {
  return line.trim().length === 0;
}

// src/core/fence.ts
var ROOT_FENCE_REGEX = /^([ \t]*)(`{3,}|~{3,})(.*)$/;
var LIST_ITEM_FENCE_REGEX = /^([ \t]*-[ \t]+(?:\[[ xX-]\][ \t]+)?)(`{3,}|~{3,})(.*)$/;
var CLOSING_FENCE_REMAINDER_REGEX = /^(`{3,}|~{3,})[ \t]*$/;
function getOpeningFenceState(line, tabSize = 4) {
  const listItemMatch = line.match(LIST_ITEM_FENCE_REGEX);
  if (listItemMatch) {
    const marker2 = listItemMatch[2] ?? "";
    const leading = (listItemMatch[1] ?? "").match(/^[ \t]*/)?.[0] ?? "";
    return {
      char: marker2[0],
      length: marker2.length,
      minClosingIndentColumns: measureIndentColumns(leading, tabSize),
      maxClosingIndentColumns: null
    };
  }
  const rootMatch = line.match(ROOT_FENCE_REGEX);
  if (!rootMatch) {
    return null;
  }
  const marker = rootMatch[2] ?? "";
  const indentColumns = measureIndentColumns(rootMatch[1] ?? "", tabSize);
  return {
    char: marker[0],
    length: marker.length,
    // 缩进不设上限：见文件头部关于 Logseq 列表内代码块的说明。
    minClosingIndentColumns: indentColumns,
    maxClosingIndentColumns: null
  };
}
function isClosingFence(line, state, tabSize = 4) {
  const indentation = line.match(/^[ \t]*/)?.[0] ?? "";
  const indentColumns = measureIndentColumns(indentation, tabSize);
  if (indentColumns < state.minClosingIndentColumns) {
    return false;
  }
  if (state.maxClosingIndentColumns !== null && indentColumns > state.maxClosingIndentColumns) {
    return false;
  }
  const remainder = line.slice(indentation.length);
  const markerMatch = remainder.match(CLOSING_FENCE_REMAINDER_REGEX);
  if (!markerMatch) {
    return false;
  }
  const marker = markerMatch[1] ?? "";
  return marker[0] === state.char && marker.length >= state.length;
}
function skipInlineCodeSpan(line, start) {
  let ticks = 0;
  while (start + ticks < line.length && line[start + ticks] === "`") {
    ticks++;
  }
  const delimiter = "`".repeat(ticks);
  const closingIndex = line.indexOf(delimiter, start + ticks);
  if (closingIndex === -1) {
    return start + ticks;
  }
  return closingIndex + ticks;
}

// src/core/preamble.ts
var PAGE_PROPERTY_REGEX = /^\s*[^-\s].*?::\s*.*$/;
function skipPreamble(lines) {
  const pageProperties = [];
  let lineNumber = 0;
  if (lines.length > 0 && (lines[0] ?? "").trim() === "---") {
    lineNumber = 1;
    while (lineNumber < lines.length) {
      const trimmed = (lines[lineNumber] ?? "").trim();
      lineNumber++;
      if (trimmed === "---" || trimmed === "...") {
        break;
      }
    }
  }
  while (lineNumber < lines.length) {
    const line = lines[lineNumber] ?? "";
    if (isBlankLine(line)) {
      lineNumber++;
      continue;
    }
    if (PAGE_PROPERTY_REGEX.test(line)) {
      pageProperties.push(line);
      lineNumber++;
      continue;
    }
    break;
  }
  return { startLine: lineNumber, pageProperties };
}

// src/core/refScanner.ts
var BLOCK_REF_PATTERN = /(?:\{\{\s*embed\s*(?:\(\(\s*([A-Za-z0-9_-]{36,})\s*\)\)|（（\s*([A-Za-z0-9_-]{36,})\s*））)\s*\}\})|(?:\(\(\s*([A-Za-z0-9_-]{36,})\s*\)\)|（（\s*([A-Za-z0-9_-]{36,})\s*））)/g;
function computeInlineCodeRanges(line) {
  const ranges = [];
  let index = 0;
  while (index < line.length) {
    if (line[index] === "`") {
      const end = skipInlineCodeSpan(line, index);
      ranges.push([index, end]);
      index = end;
      continue;
    }
    index++;
  }
  return ranges;
}
function isInsideRanges(ranges, position) {
  for (const [start, end] of ranges) {
    if (position >= start && position < end) {
      return true;
    }
  }
  return false;
}
function scanLine(line, lineNumber, out) {
  BLOCK_REF_PATTERN.lastIndex = 0;
  const inlineCodeRanges = computeInlineCodeRanges(line);
  let match;
  while ((match = BLOCK_REF_PATTERN.exec(line)) !== null) {
    if (isInsideRanges(inlineCodeRanges, match.index)) {
      continue;
    }
    const embedUuid = match[1] ?? match[2];
    const inlineUuid = match[3] ?? match[4];
    const rawUuid = embedUuid ?? inlineUuid;
    if (!rawUuid) {
      continue;
    }
    out.push({
      uuid: rawUuid.toLowerCase(),
      line: lineNumber,
      column: match.index,
      // 范围覆盖整个表达式：embed 时含 `{{embed ` 与 `}}`，
      // 这样行内渲染才能把外壳一起替换掉，不会留下 `{{embed 标题}}` 这种残骸。
      endColumn: match.index + match[0].length,
      kind: embedUuid ? "embed" : "inline"
    });
  }
}
function scanReferences(lines, tabSize = 4) {
  const hits = [];
  let inFrontmatter = lines.length > 0 && (lines[0] ?? "").trim() === "---";
  let fence = null;
  for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
    const line = lines[lineNumber] ?? "";
    if (inFrontmatter) {
      const trimmed = line.trim();
      if (lineNumber > 0 && (trimmed === "---" || trimmed === "...")) {
        inFrontmatter = false;
      }
      continue;
    }
    if (fence) {
      if (isClosingFence(line, fence, tabSize)) {
        fence = null;
      }
      continue;
    }
    const openingFence = getOpeningFenceState(line, tabSize);
    if (openingFence) {
      fence = openingFence;
      continue;
    }
    scanLine(line, lineNumber, hits);
  }
  return hits;
}

// src/core/blockParser.ts
var BLOCK_ID_REGEX = /^\s*id::\s*([a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12})\s*$/i;
var BLOCK_PROPERTY_REGEX = /^\s*[A-Za-z0-9_./-]+::(?:\s|$)/;
function isBlockPropertyLine(line) {
  return BLOCK_PROPERTY_REGEX.test(line);
}
function parseMarkdown(path11, content, options = {}) {
  const tabSize = options.tabSize ?? 4;
  const lines = splitLines(content);
  const blocks = [];
  const stack = [];
  const blockAtStartLine = /* @__PURE__ */ new Map();
  const ownEndLines = [];
  const { startLine, pageProperties } = skipPreamble(lines);
  let lineNumber = startLine;
  let fence = null;
  let pendingBlanks = [];
  const appendToCurrent = (blockIndex, line, atLine) => {
    const block = blocks[blockIndex];
    if (!block) {
      return;
    }
    if (pendingBlanks.length > 0) {
      block.ownLines.push(...pendingBlanks);
      pendingBlanks = [];
    }
    block.ownLines.push(line);
    ownEndLines[blockIndex] = atLine;
  };
  const pushRootBlock = (line, atLine, indent) => {
    const index = blocks.length;
    blocks.push({
      startLine: atLine,
      endLine: atLine,
      indent,
      ownLines: [line],
      parent: -1,
      children: []
    });
    ownEndLines.push(atLine);
    stack.push(index);
    blockAtStartLine.set(atLine, index);
    pendingBlanks = [];
  };
  for (; lineNumber < lines.length; lineNumber++) {
    const line = lines[lineNumber] ?? "";
    const topIndex = stack.length > 0 ? stack[stack.length - 1] : -1;
    const top = topIndex >= 0 ? blocks[topIndex] : void 0;
    if (fence) {
      if (top) {
        appendToCurrent(topIndex, line, lineNumber);
      }
      if (isClosingFence(line, fence, tabSize)) {
        fence = null;
      }
      continue;
    }
    const blockLine = parseSourceBlockLine(line);
    if (blockLine) {
      const indent2 = measureIndentColumns(blockLine.leadingWhitespace, tabSize);
      while (stack.length > 0) {
        const stackTop = blocks[stack[stack.length - 1]];
        if (!stackTop || stackTop.indent < indent2) {
          break;
        }
        stack.pop();
      }
      const parent = stack.length > 0 ? stack[stack.length - 1] : -1;
      const index = blocks.length;
      blocks.push({
        startLine: lineNumber,
        endLine: lineNumber,
        indent: indent2,
        ownLines: [line],
        parent,
        children: []
      });
      ownEndLines.push(lineNumber);
      if (parent >= 0) {
        blocks[parent]?.children.push(index);
      }
      stack.push(index);
      blockAtStartLine.set(lineNumber, index);
      const openingFence2 = getOpeningFenceState(line, tabSize);
      if (openingFence2) {
        fence = openingFence2;
      }
      pendingBlanks = [];
      continue;
    }
    if (!top || topIndex < 0) {
      if (isBlankLine(line)) {
        continue;
      }
      pushRootBlock(line, lineNumber, lineIndentColumns(line, tabSize));
      continue;
    }
    if (isBlankLine(line)) {
      pendingBlanks.push(line);
      continue;
    }
    const indent = lineIndentColumns(line, tabSize);
    if (indent === 0 && isAtxHeadingLine(line)) {
      stack.length = 0;
      pushRootBlock(line, lineNumber, 0);
      continue;
    }
    const idMatch = line.match(BLOCK_ID_REGEX);
    if (idMatch && idMatch[1] && indent >= top.indent) {
      if (!top.id) {
        top.id = idMatch[1].toLowerCase();
      }
      appendToCurrent(topIndex, line, lineNumber);
      continue;
    }
    if (indent <= top.indent) {
      if (indent === top.indent && BLOCK_PROPERTY_REGEX.test(line)) {
        appendToCurrent(topIndex, line, lineNumber);
        continue;
      }
      pendingBlanks = [];
      continue;
    }
    appendToCurrent(topIndex, line, lineNumber);
    const openingFence = getOpeningFenceState(line, tabSize);
    if (openingFence) {
      fence = openingFence;
    }
  }
  for (let index = blocks.length - 1; index >= 0; index--) {
    const block = blocks[index];
    if (!block) {
      continue;
    }
    let end = ownEndLines[index] ?? block.startLine;
    for (const childIndex of block.children) {
      const child = blocks[childIndex];
      if (child && child.endLine > end) {
        end = child.endLine;
      }
    }
    block.endLine = end;
  }
  const blocksById = /* @__PURE__ */ new Map();
  for (let index = 0; index < blocks.length; index++) {
    const id = blocks[index]?.id;
    if (!id) {
      continue;
    }
    const existing = blocksById.get(id);
    if (existing) {
      existing.push(index);
    } else {
      blocksById.set(id, [index]);
    }
  }
  return {
    path: path11,
    lines,
    blocks,
    blockAtStartLine,
    blocksById,
    references: scanReferences(lines, tabSize),
    pageProperties
  };
}

// src/core/graphIndex.ts
var GraphIndex = class _GraphIndex {
  tabSize;
  /**
   * 并发读取的文件数上限。
   *
   * 为什么需要上限：`workspace.fs.readFile` 每个文件都是一次扩展宿主 →
   * 主进程的往返，一次 `Promise.all(上千个)` 会在 Windows 上撞 EMFILE，
   * 在远程工作区上也会把请求堆满。
   *
   * 为什么是 16：实测 1166 个文件，串行 366ms、并发 8 约 120ms、
   * 并发 16 约 100ms、并发 32 约 107ms —— 16 已到饱和点，再高只是徒增风险。
   */
  static READ_CONCURRENCY = 16;
  /** 文件路径 → 解析结果。 */
  files = /* @__PURE__ */ new Map();
  /** uuid → 块位置（数组承载重复 ID）。 */
  byId = /* @__PURE__ */ new Map();
  /** uuid → 引用位置。 */
  refsById = /* @__PURE__ */ new Map();
  /** 文件路径 → 该文件的引用命中（增量更新时用于精确移除旧数据）。 */
  refsByFile = /* @__PURE__ */ new Map();
  stats = {
    fileCount: 0,
    blockCount: 0,
    idBlockCount: 0,
    referenceCount: 0,
    duplicateIdCount: 0,
    readMs: 0,
    parseMs: 0,
    listMs: 0,
    elapsedMs: 0
  };
  constructor(options = {}) {
    this.tabSize = options.tabSize ?? 4;
  }
  /** 清空全部索引。 */
  clear() {
    this.files.clear();
    this.byId.clear();
    this.refsById.clear();
    this.refsByFile.clear();
    this.stats = {
      fileCount: 0,
      blockCount: 0,
      idBlockCount: 0,
      referenceCount: 0,
      duplicateIdCount: 0,
      readMs: 0,
      parseMs: 0,
      listMs: 0,
      elapsedMs: 0
    };
  }
  /**
   * 全量重建索引。
   *
   * @param filePaths 参与索引的文件路径列表
   * @param read 读取文件内容；由调用方决定用 node:fs 还是 vscode.workspace.fs
   * @param options.listMs 调用方枚举这些文件的耗时；本层无法自行测量，
   *   但 `elapsedMs` 要代表用户实际等待的时间，所以由调用方回填。
   */
  async rebuild(filePaths, read, options = {}) {
    const startedAt = performance.now();
    this.clear();
    const contents = await this.readConcurrently(filePaths, read);
    const readMs = performance.now() - startedAt;
    const parseStartedAt = performance.now();
    const prepared = new Array(filePaths.length);
    for (let index = 0; index < filePaths.length; index++) {
      const filePath = filePaths[index];
      const content = contents[index];
      if (filePath === void 0 || content === void 0) {
        continue;
      }
      prepared[index] = parseMarkdown(filePath, content, { tabSize: this.tabSize });
    }
    const parseMs = performance.now() - parseStartedAt;
    for (const parsed of prepared) {
      if (parsed) {
        this.commitParsedFile(parsed);
      }
    }
    this.recomputeStats(
      performance.now() - startedAt + (options.listMs ?? 0),
      readMs,
      parseMs,
      options.listMs ?? 0
    );
    return this.stats;
  }
  /**
   * 有界并发读取，结果按传入顺序返回。
   *
   * 单文件读失败时该位留空（undefined），不影响其余文件——
   * 一个被占用/权限异常的文件不能让整次索引失败。
   *
   * 顺序为什么重要：`byId` 用数组承载重复 ID，提交顺序直接决定
   * `lookupBlocks` 的候选顺序；`listFiles()` 的顺序也会进工具输出。
   * 若按完成顺序提交，两次重建的候选顺序会无端抖动。
   */
  async readConcurrently(filePaths, read) {
    const contents = new Array(filePaths.length);
    let nextIndex = 0;
    const worker = async () => {
      for (; ; ) {
        const index = nextIndex++;
        if (index >= filePaths.length) {
          return;
        }
        const filePath = filePaths[index];
        if (filePath === void 0) {
          continue;
        }
        try {
          contents[index] = await read(filePath);
        } catch {
        }
      }
    };
    const workerCount = Math.min(_GraphIndex.READ_CONCURRENCY, filePaths.length);
    await Promise.all(Array.from({ length: workerCount }, worker));
    return contents;
  }
  /**
   * 增量更新单个文件。
   *
   * 先精确移除该文件此前贡献的块与引用，再重新解析，
   * 避免「同一个 UUID 被记录了两次」导致重复 ID 误报。
   */
  updateFile(path11, content) {
    this.removeFile(path11);
    this.indexOne(path11, content);
    this.recomputeStats(this.stats.elapsedMs, this.stats.readMs, this.stats.parseMs, this.stats.listMs);
  }
  /** 从索引中移除一个文件贡献的全部数据。 */
  removeFile(path11) {
    const previous = this.files.get(path11);
    if (previous) {
      for (const uuid of previous.blocksById.keys()) {
        const locations = this.byId.get(uuid);
        if (!locations) {
          continue;
        }
        const remaining = locations.filter((location) => location.path !== path11);
        if (remaining.length > 0) {
          this.byId.set(uuid, remaining);
        } else {
          this.byId.delete(uuid);
        }
      }
      this.files.delete(path11);
    }
    const previousRefs = this.refsByFile.get(path11);
    if (previousRefs) {
      for (const uuid of new Set(previousRefs.map((hit) => hit.uuid))) {
        const records = this.refsById.get(uuid);
        if (!records) {
          continue;
        }
        const remaining = records.filter((record) => record.path !== path11);
        if (remaining.length > 0) {
          this.refsById.set(uuid, remaining);
        } else {
          this.refsById.delete(uuid);
        }
      }
      this.refsByFile.delete(path11);
    }
  }
  /** 解析并写入单个文件。 */
  indexOne(path11, content) {
    this.commitParsedFile(parseMarkdown(path11, content, { tabSize: this.tabSize }));
  }
  /**
   * 把一个已解析的文件写入索引。
   *
   * 与 `indexOne` 分开是为了让 `rebuild` 能把「解析」放进并发池、
   * 而把「写索引」留到按顺序提交阶段——写索引本身是纯内存操作，不需要并发。
   */
  commitParsedFile(parsed) {
    const path11 = parsed.path;
    this.files.set(path11, parsed);
    for (const [uuid, indexes] of parsed.blocksById) {
      const locations = this.byId.get(uuid) ?? [];
      for (const blockIndex of indexes) {
        locations.push({ path: path11, blockIndex });
      }
      this.byId.set(uuid, locations);
    }
    const hits = parsed.references;
    if (hits.length > 0) {
      this.refsByFile.set(path11, hits);
      for (const hit of hits) {
        const records = this.refsById.get(hit.uuid) ?? [];
        records.push({ path: path11, hit });
        this.refsById.set(hit.uuid, records);
      }
    }
  }
  /**
   * 重算统计信息。
   *
   * readMs / parseMs / listMs 由调用方提供：
   * - 全量重建时是本次实测值；
   * - 增量更新（updateFile / removeFile）不重新读取全库，沿用上一次全量重建的值，
   *   避免把「一次增量更新的耗时」误报成整库索引耗时。
   */
  recomputeStats(elapsedMs, readMs, parseMs, listMs) {
    let blockCount = 0;
    let idBlockCount = 0;
    let duplicateIdCount = 0;
    for (const parsed of this.files.values()) {
      blockCount += parsed.blocks.length;
      idBlockCount += parsed.blocksById.size;
    }
    for (const locations of this.byId.values()) {
      if (locations.length > 1) {
        duplicateIdCount++;
      }
    }
    let referenceCount = 0;
    for (const hits of this.refsByFile.values()) {
      referenceCount += hits.length;
    }
    this.stats = {
      fileCount: this.files.size,
      blockCount,
      idBlockCount,
      referenceCount,
      duplicateIdCount,
      readMs,
      parseMs,
      listMs,
      elapsedMs
    };
  }
  /** 查询一个 UUID 对应的全部块位置（可能有重复 ID）。 */
  lookup(uuid) {
    return this.byId.get(uuid.toLowerCase()) ?? [];
  }
  /**
   * 查询 UUID 对应的块，并把解析结果一并返回。
   *
   * 返回数组：正常情况长度为 1，重复 ID 时会有多个候选。
   */
  lookupBlocks(uuid) {
    const locations = this.lookup(uuid);
    const results = [];
    for (const location of locations) {
      const parsed = this.files.get(location.path);
      if (!parsed) {
        continue;
      }
      results.push({ location, parsed, blockIndex: location.blockIndex });
    }
    return results;
  }
  /** 查询哪些地方引用了该 UUID。 */
  findBacklinks(uuid) {
    const records = this.refsById.get(uuid.toLowerCase()) ?? [];
    const entries = [];
    for (const record of records) {
      const parsed = this.files.get(record.path);
      const lineText = parsed?.lines[record.hit.line] ?? "";
      const blockIndex = parsed ? findBlockAtLine(parsed, record.hit.line) : -1;
      entries.push({ path: record.path, hit: record.hit, lineText, blockIndex });
    }
    return entries;
  }
  /** 取某文件的解析结果。 */
  getParsedFile(path11) {
    return this.files.get(path11);
  }
  /** 列出全部已索引文件路径。 */
  listFiles() {
    return [...this.files.keys()];
  }
  /** 取当前统计信息。 */
  getStats() {
    return this.stats;
  }
};
function findBlockAtLine(parsed, lineNumber) {
  let best = -1;
  for (let index = 0; index < parsed.blocks.length; index++) {
    const block = parsed.blocks[index];
    if (!block) {
      continue;
    }
    if (lineNumber >= block.startLine && lineNumber <= block.endLine) {
      if (best === -1 || (parsed.blocks[best]?.indent ?? -1) <= block.indent) {
        best = index;
      }
    }
  }
  return best;
}

// src/core/graphFileRouter.ts
var path2 = __toESM(require("node:path"));

// src/core/i18n.ts
function interpolate(message, args) {
  if (args.length === 0) {
    return message;
  }
  return message.replace(/\{(\d+)\}/g, (placeholder, index) => {
    const value = args[Number(index)];
    return value === void 0 ? placeholder : String(value);
  });
}
var passthrough = (message, ...args) => interpolate(message, args);
var current = passthrough;
function setTranslator(next) {
  current = next;
}
function t(message, ...args) {
  return current(message, ...args);
}

// src/core/multiGraph.ts
var path = __toESM(require("node:path"));
function getPathApi(platform) {
  return platform === "win32" ? path.win32 : path.posix;
}
function stripTrailingSeparators(target, platform) {
  const pathApi = getPathApi(platform);
  let normalized = pathApi.normalize(target.trim());
  const parsedRoot = pathApi.parse(normalized).root;
  while (normalized.length > parsedRoot.length && (normalized.endsWith("/") || normalized.endsWith("\\"))) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}
function normalizeGraphKey(root, platform = process.platform) {
  const normalized = stripTrailingSeparators(root, platform);
  return platform === "win32" ? normalized.toLowerCase() : normalized;
}
function isPathWithinRoot(filePath, root, platform = process.platform) {
  const pathApi = getPathApi(platform);
  const rootKey = normalizeGraphKey(root, platform);
  const fileKey = normalizeGraphKey(filePath, platform);
  const rel = pathApi.relative(rootKey, fileKey);
  return rel === "" || !rel.startsWith("..") && !pathApi.isAbsolute(rel);
}
function findOwningGraphRoot(filePath, roots, platform = process.platform) {
  const pathApi = getPathApi(platform);
  const fileKey = normalizeGraphKey(filePath, platform);
  let bestRoot;
  let bestLen = -1;
  for (const root of roots) {
    const rootKey = normalizeGraphKey(root, platform);
    const rel = pathApi.relative(rootKey, fileKey);
    const inside = rel === "" || !rel.startsWith("..") && !pathApi.isAbsolute(rel);
    if (inside && rootKey.length > bestLen) {
      bestLen = rootKey.length;
      bestRoot = root;
    }
  }
  return bestRoot;
}
function resolveRelativeFileAcrossGraphs(relativePath, roots, exists, platform = process.platform) {
  const pathApi = getPathApi(platform);
  const normalizedRel = pathApi.normalize(relativePath.trim());
  if (normalizedRel.startsWith("..") || pathApi.isAbsolute(normalizedRel)) {
    return { kind: "not-found" };
  }
  const candidates = [];
  for (const graphRoot of roots) {
    const absolutePath = pathApi.resolve(graphRoot, normalizedRel);
    const rel = pathApi.relative(
      normalizeGraphKey(graphRoot, platform),
      normalizeGraphKey(absolutePath, platform)
    );
    if (rel.startsWith("..") || pathApi.isAbsolute(rel)) {
      continue;
    }
    if (exists(absolutePath)) {
      candidates.push({ graphRoot, absolutePath });
    }
  }
  if (candidates.length === 1) {
    return {
      kind: "unique",
      graphRoot: candidates[0].graphRoot,
      absolutePath: candidates[0].absolutePath
    };
  }
  if (candidates.length > 1) {
    return { kind: "ambiguous", candidates };
  }
  return { kind: "not-found" };
}
function buildGraphDisplayNameMap(roots, platform = process.platform) {
  const pathApi = getPathApi(platform);
  const entries = roots.map((root) => {
    const clean = stripTrailingSeparators(root, platform);
    const parsed = pathApi.parse(clean);
    const rest = clean.slice(parsed.root.length);
    const segments = rest.split(/[\\/]+/).filter((part) => part.length > 0);
    return {
      key: normalizeGraphKey(root, platform),
      clean,
      rootPart: parsed.root.replace(/\\/g, "/"),
      segments,
      depth: 1
    };
  });
  const labelOf = (entry) => {
    if (entry.segments.length === 0) {
      return entry.rootPart || entry.clean.replace(/\\/g, "/");
    }
    const count = Math.min(entry.depth, entry.segments.length);
    const tail = entry.segments.slice(entry.segments.length - count).join("/");
    if (entry.depth > entry.segments.length) {
      return `${entry.rootPart}${tail}`;
    }
    return tail;
  };
  const compareKey = (label) => platform === "win32" ? label.toLowerCase() : label;
  const maxDepth = Math.max(1, ...entries.map((entry) => entry.segments.length + 1));
  for (let round = 0; round <= maxDepth; round++) {
    const groups = /* @__PURE__ */ new Map();
    for (const entry of entries) {
      const groupKey = compareKey(labelOf(entry));
      const list = groups.get(groupKey);
      if (list) {
        list.push(entry);
      } else {
        groups.set(groupKey, [entry]);
      }
    }
    let widened = false;
    for (const group of groups.values()) {
      if (group.length <= 1) {
        continue;
      }
      for (const entry of group) {
        if (entry.depth <= entry.segments.length) {
          entry.depth += 1;
          widened = true;
        }
      }
    }
    if (!widened) {
      break;
    }
  }
  const result = /* @__PURE__ */ new Map();
  for (const entry of entries) {
    result.set(entry.key, labelOf(entry));
  }
  return result;
}
function formatMultiGraphDisplayPath(absolutePath, graphRoot, multiGraph, allRoots, platform = process.platform) {
  const pathApi = getPathApi(platform);
  const cleanPath = stripTrailingSeparators(absolutePath, platform);
  const cleanRoot = stripTrailingSeparators(graphRoot, platform);
  const relative4 = pathApi.relative(cleanRoot, cleanPath).replace(/\\/g, "/");
  const displayRel = relative4.startsWith("..") || pathApi.isAbsolute(relative4) ? cleanPath.replace(/\\/g, "/") : relative4;
  if (!multiGraph) {
    return displayRel;
  }
  let graphName = pathApi.basename(cleanRoot);
  if (allRoots && allRoots.length > 1) {
    const map = buildGraphDisplayNameMap(allRoots, platform);
    graphName = map.get(normalizeGraphKey(graphRoot, platform)) ?? graphName;
  }
  return `[${graphName}] ${displayRel}`;
}

// src/core/graphFileRouter.ts
function cleanRawPath(input) {
  return input.trim().replace(/^["']+|["']+$/g, "");
}
function findGraphEntryBySelector(selector, entries, platform = process.platform) {
  const cleaned = cleanRawPath(selector);
  if (!cleaned) {
    return void 0;
  }
  const key = normalizeGraphKey(cleaned, platform);
  const exact = entries.find((entry) => normalizeGraphKey(entry.root, platform) === key);
  if (exact) {
    return exact;
  }
  const pathApi = platform === "win32" ? path2.win32 : path2.posix;
  const lower = cleaned.toLowerCase();
  const nameMap = buildGraphDisplayNameMap(
    entries.map((entry) => entry.root),
    platform
  );
  const byName = entries.filter((entry) => {
    const computed = nameMap.get(normalizeGraphKey(entry.root, platform)) ?? "";
    const base = pathApi.basename(entry.root);
    return entry.name?.toLowerCase() === lower || computed.toLowerCase() === lower || base.toLowerCase() === lower;
  });
  return byName.length === 1 ? byName[0] : void 0;
}
function routeGraphFile(options) {
  const platform = options.platform ?? process.platform;
  const pathApi = platform === "win32" ? path2.win32 : path2.posix;
  const filePath = cleanRawPath(options.rawFilePath);
  const { roots, exists } = options;
  const rootListText = roots.length > 0 ? roots.join("\n  - ") : t("(not detected)");
  const formatDisplay = (abs, ownerRoot) => ownerRoot ? formatMultiGraphDisplayPath(abs, ownerRoot, roots.length > 1, roots, platform) : abs.replace(/\\/g, "/");
  if (options.requestedGraphRoot && cleanRawPath(options.requestedGraphRoot).length > 0) {
    const requested = cleanRawPath(options.requestedGraphRoot);
    const scoped = findGraphEntryBySelector(
      requested,
      roots.map((root) => ({ root })),
      platform
    );
    if (!scoped) {
      return {
        kind: "not-found",
        message: t(
          'Graph root "{0}" is not loaded. Currently indexed graph roots:\n  - {1}',
          requested,
          rootListText
        )
      };
    }
    const candidate = pathApi.isAbsolute(filePath) ? pathApi.normalize(filePath) : pathApi.resolve(scoped.root, filePath);
    if (!isPathWithinRoot(candidate, scoped.root, platform)) {
      return {
        kind: "not-found",
        message: t(
          'Path "{0}" is outside the specified graph root "{1}".',
          filePath,
          scoped.root
        )
      };
    }
    if (!exists(candidate)) {
      return {
        kind: "not-found",
        message: t(
          "Cannot read file: {0}\nCheck that the path is correct. Currently indexed graph roots:\n  - {1}",
          candidate,
          rootListText
        )
      };
    }
    return {
      kind: "ok",
      absolutePath: candidate,
      graphRoot: scoped.root,
      displayPath: formatDisplay(candidate, scoped.root)
    };
  }
  if (pathApi.isAbsolute(filePath)) {
    const normalized = pathApi.normalize(filePath);
    const owner = findOwningGraphRoot(normalized, roots, platform);
    if (!exists(normalized)) {
      return {
        kind: "not-found",
        message: t(
          "Cannot read file: {0}\nCheck that the path is correct. Currently indexed graph roots:\n  - {1}",
          normalized,
          rootListText
        )
      };
    }
    return {
      kind: "ok",
      absolutePath: normalized,
      graphRoot: owner,
      displayPath: formatDisplay(normalized, owner)
    };
  }
  if (roots.length === 0) {
    const candidate = options.fallbackFolder ? pathApi.normalize(pathApi.join(options.fallbackFolder, filePath)) : pathApi.normalize(filePath);
    if (!exists(candidate)) {
      return {
        kind: "not-found",
        message: t(
          "Cannot read file: {0}\nCheck that the path is correct. The graph root is: {1}",
          candidate,
          t("(not detected)")
        )
      };
    }
    return {
      kind: "ok",
      absolutePath: candidate,
      graphRoot: void 0,
      displayPath: candidate.replace(/\\/g, "/")
    };
  }
  const resolved = resolveRelativeFileAcrossGraphs(filePath, roots, exists, platform);
  if (resolved.kind === "unique") {
    return {
      kind: "ok",
      absolutePath: resolved.absolutePath,
      graphRoot: resolved.graphRoot,
      displayPath: formatDisplay(resolved.absolutePath, resolved.graphRoot)
    };
  }
  if (resolved.kind === "ambiguous") {
    const candidateLines = resolved.candidates.map((item) => `  - ${item.absolutePath} (graphRoot: ${item.graphRoot})`).join("\n");
    return {
      kind: "ambiguous",
      candidates: resolved.candidates,
      message: t(
        'Relative path "{0}" matches files in multiple graphs. Pass an absolute path or specify graphRoot to disambiguate:\n{1}',
        filePath,
        candidateLines
      )
    };
  }
  return {
    kind: "not-found",
    message: t(
      'Cannot find "{0}" in any indexed graph. Check the path or pass an absolute path. Currently indexed graph roots:\n  - {1}',
      filePath,
      rootListText
    )
  };
}

// index-store.ts
var crypto = __toESM(require("node:crypto"));
var fs = __toESM(require("node:fs"));
var os = __toESM(require("node:os"));
var path3 = __toESM(require("node:path"));
var INDEX_VERSION = 2;
var SKIP_DIRS = /* @__PURE__ */ new Set([
  "logseq",
  "assets",
  "outline-assistant",
  "dist",
  "node_modules",
  ".git",
  ".obsidian",
  ".recycle",
  ".tine-trash",
  "bak"
]);
var NOTE_DIR_NAMES = ["pages", "journals"];
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function ownGet(record, key) {
  return Object.hasOwn(record, key) ? record[key] : void 0;
}
function ownHas(record, key) {
  return Object.hasOwn(record, key);
}
function resolveCanonicalPath(target) {
  const resolved = path3.resolve(target);
  try {
    return fs.realpathSync(resolved);
  } catch {
    const missingParts = [];
    let current2 = resolved;
    while (true) {
      const parent = path3.dirname(current2);
      if (parent === current2) {
        return resolved;
      }
      missingParts.unshift(path3.basename(current2));
      current2 = parent;
      try {
        const realParent = fs.realpathSync(current2);
        return path3.join(realParent, ...missingParts);
      } catch {
      }
    }
  }
}
function canonicalRootKey(root) {
  return normalizeGraphKey(resolveCanonicalPath(root));
}
function hashGraphKey(key) {
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 12);
}
function defaultCacheDir() {
  let home = "";
  try {
    home = os.homedir();
  } catch {
    home = "";
  }
  const base = home && home.trim().length > 0 ? home : os.tmpdir();
  return path3.join(base, ".cache", "bri");
}
function walkMarkdown(root, options = {}) {
  const out = [];
  const rootKey = canonicalRootKey(root);
  const excludedKeys = /* @__PURE__ */ new Set();
  for (const ex of options.excludeRoots ?? []) {
    const exKey = canonicalRootKey(ex);
    if (exKey !== rootKey) {
      excludedKeys.add(exKey);
    }
  }
  const isExcludedDir = (absDir) => {
    if (excludedKeys.size === 0) return false;
    return excludedKeys.has(canonicalRootKey(absDir));
  };
  const visit = (abs, rel) => {
    let items;
    try {
      items = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of items) {
      if (e.name.startsWith(".")) continue;
      const a = path3.join(abs, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name.toLowerCase())) continue;
        if (isExcludedDir(a)) continue;
        visit(a, r);
      } else if (e.name.toLowerCase().endsWith(".md")) {
        out.push({ abs: a, rel: r });
      }
    }
  };
  let rootItems;
  try {
    rootItems = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  const noteDirs = [];
  for (const e of rootItems) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    if (NOTE_DIR_NAMES.includes(e.name.toLowerCase())) noteDirs.push(e.name);
  }
  if (noteDirs.length > 0) {
    for (const name of noteDirs) {
      const dirAbs = path3.join(root, name);
      if (!isExcludedDir(dirAbs)) {
        visit(dirAbs, name);
      }
    }
    return out;
  }
  visit(root, "");
  return out;
}
function emptyIndex(root, canonicalRoot) {
  return {
    version: INDEX_VERSION,
    builtAt: 0,
    root,
    canonicalRoot,
    files: {},
    ids: {},
    refs: {},
    byFile: {}
  };
}
function addFile(index, entry) {
  let content;
  try {
    content = fs.readFileSync(entry.abs, "utf8");
  } catch {
    return;
  }
  const parsed = parseMarkdown(entry.rel, content, { tabSize: 4 });
  const ids = [];
  for (const uuid of parsed.blocksById.keys()) {
    ids.push(uuid);
    const list = ownGet(index.ids, uuid);
    if (list) {
      if (!list.includes(entry.rel)) list.push(entry.rel);
    } else {
      index.ids[uuid] = [entry.rel];
    }
  }
  const refs = [];
  for (const hit of parsed.references) {
    const list = ownGet(index.refs, hit.uuid);
    if (list) {
      list.push([entry.rel, hit.line]);
    } else {
      index.refs[hit.uuid] = [[entry.rel, hit.line]];
    }
    if (!refs.includes(hit.uuid)) refs.push(hit.uuid);
  }
  index.byFile[entry.rel] = { ids, refs };
}
function removeFileEntries(index, rel) {
  const rec = ownGet(index.byFile, rel);
  if (!rec) return;
  for (const uuid of rec.ids) {
    const list = ownGet(index.ids, uuid);
    if (!list) continue;
    const rest = list.filter((p) => p !== rel);
    if (rest.length > 0) index.ids[uuid] = rest;
    else delete index.ids[uuid];
  }
  for (const uuid of rec.refs) {
    const list = ownGet(index.refs, uuid);
    if (!list) continue;
    const rest = list.filter(([p]) => p !== rel);
    if (rest.length > 0) index.refs[uuid] = rest;
    else delete index.refs[uuid];
  }
  delete index.byFile[rel];
}
function refreshIndex(root, prev, options = {}) {
  const startedAt = Date.now();
  const ttlMs = options.ttlMs ?? 3e4;
  const force = options.force ?? false;
  const rootKey = canonicalRootKey(root);
  const prevKey = prev && prev.version === INDEX_VERSION ? prev.canonicalRoot ?? canonicalRootKey(prev.root) : void 0;
  const sameRoot = prevKey === rootKey;
  if (!force && prev && prev.version === INDEX_VERSION && sameRoot && Date.now() - prev.builtAt < ttlMs) {
    return { index: prev, checked: 0, changed: 0, rebuilt: false, elapsedMs: 0 };
  }
  const entries = walkMarkdown(root, { excludeRoots: options.excludeRoots });
  const current2 = {};
  for (const e of entries) {
    try {
      const st = fs.statSync(e.abs);
      current2[e.rel] = [Math.floor(st.mtimeMs), st.size];
    } catch {
    }
  }
  if (!prev || prev.version !== INDEX_VERSION || !sameRoot) {
    const index2 = emptyIndex(root, rootKey);
    for (const e of entries) addFile(index2, e);
    index2.files = current2;
    index2.builtAt = Date.now();
    return {
      index: index2,
      checked: entries.length,
      changed: entries.length,
      rebuilt: true,
      elapsedMs: Date.now() - startedAt
    };
  }
  const index = prev;
  index.root = root;
  index.canonicalRoot = rootKey;
  let changed = 0;
  for (const rel of Object.keys(index.files)) {
    if (!ownHas(current2, rel)) {
      removeFileEntries(index, rel);
      delete index.files[rel];
      changed++;
    }
  }
  for (const e of entries) {
    const old = ownGet(index.files, e.rel);
    const cur = ownGet(current2, e.rel);
    if (!cur) continue;
    if (!old || old[0] !== cur[0] || old[1] !== cur[1]) {
      removeFileEntries(index, e.rel);
      addFile(index, e);
      index.files[e.rel] = cur;
      changed++;
    }
  }
  index.builtAt = Date.now();
  return { index, checked: entries.length, changed, rebuilt: false, elapsedMs: Date.now() - startedAt };
}
function readIndex(cachePath) {
  try {
    const data = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    if (!isPlainObject(data)) return null;
    if (data.version !== INDEX_VERSION || typeof data.root !== "string") return null;
    if (!Number.isFinite(data.builtAt)) return null;
    if (!isPlainObject(data.files) || !isPlainObject(data.ids) || !isPlainObject(data.refs) || !isPlainObject(data.byFile)) {
      return null;
    }
    if (data.canonicalRoot !== void 0 && typeof data.canonicalRoot !== "string") {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}
function assertCachePathWritable(cachePath) {
  try {
    if (fs.statSync(cachePath).isDirectory()) {
      throw new Error(`--cache \u8DEF\u5F84\u6307\u5411\u76EE\u5F55\u800C\u975E\u6587\u4EF6\uFF1A${cachePath}\uFF08\u8BF7\u4F20\u5165 .json \u6587\u4EF6\u8DEF\u5F84\uFF09`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("--cache \u8DEF\u5F84\u6307\u5411\u76EE\u5F55")) {
      throw err;
    }
  }
}
function writeIndex(cachePath, index) {
  const tmp = `${cachePath}.tmp.${process.pid}`;
  try {
    fs.mkdirSync(path3.dirname(cachePath), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(index));
    fs.renameSync(tmp, cachePath);
  } catch {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
    }
  }
}
function indexSizeKB(index) {
  return +(Buffer.byteLength(JSON.stringify(index)) / 1024).toFixed(0);
}

// cli-multi.ts
var DEFAULT_TTL_MS = 3e4;
var str = (v) => typeof v === "string" ? v : void 0;
function num(v) {
  const s = str(v);
  if (s === void 0) return void 0;
  const trimmed = s.trim();
  if (trimmed.length === 0) return void 0;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : void 0;
}
function parseLimit(v, defaultValue, maxValue = 200) {
  const parsed = num(v);
  if (parsed === void 0) return defaultValue;
  return Math.max(1, Math.min(Math.trunc(parsed), maxValue));
}
function parseNonNegativeNumber(v, flagName, defaultValue) {
  const s = str(v);
  if (s === void 0) return defaultValue;
  const n = num(v);
  if (n === void 0 || n < 0) {
    throw new Error(`\u53C2\u6570 ${flagName} \u5FC5\u987B\u662F\u975E\u8D1F\u6570\uFF0C\u6536\u5230\uFF1A${s}`);
  }
  return n;
}
function parsePositiveInt(v, flagName, defaultValue) {
  const s = str(v);
  if (s === void 0) return defaultValue;
  const n = num(v);
  if (n === void 0 || n < 1) {
    throw new Error(`\u53C2\u6570 ${flagName} \u5FC5\u987B\u662F >= 1 \u7684\u6570\u5B57\uFF0C\u6536\u5230\uFF1A${s}`);
  }
  return Math.trunc(n);
}
function normalizeUuidInput(raw) {
  let s = raw.trim();
  while (s.startsWith('"') && s.endsWith('"') && s.length >= 2 || s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    s = s.slice(1, -1).trim();
  }
  return s.replace(/^\(\((.*)\)\)$/s, "$1").replace(/^（（(.*)））$/s, "$1").trim().toLowerCase();
}
function dedupeUuids(rawList) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const raw of rawList) {
    const u = normalizeUuidInput(raw);
    if (!u || seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}
function splitRootList(raw) {
  return raw.split(/[,;\r\n]+/).map((item) => cleanRawPath(item)).filter((item) => item.length > 0);
}
function isExistingDirectory(target) {
  try {
    return fs2.statSync(target).isDirectory() ? "dir" : "not-dir";
  } catch {
    return "missing";
  }
}
function checkSubdirMistake(root) {
  const base = path4.basename(root).toLowerCase();
  if (!NOTE_DIR_NAMES.includes(base)) return void 0;
  const parent = path4.dirname(root);
  if (parent === root) return void 0;
  const hasLogseq = isExistingDirectory(path4.join(parent, "logseq")) === "dir";
  const siblingName = base === "pages" ? "journals" : "pages";
  let hasSibling = false;
  try {
    hasSibling = fs2.readdirSync(parent, { withFileTypes: true }).some((e) => e.isDirectory() && e.name.toLowerCase() === siblingName);
  } catch {
    hasSibling = false;
  }
  if (hasLogseq || hasSibling) {
    return `\u63D0\u793A\uFF1A\u6839\u76EE\u5F55\u300C${root}\u300D\u7591\u4F3C\u6307\u5411\u6B63\u6587\u5B50\u76EE\u5F55\uFF1B\u901A\u5E38\u5E94\u4F20\u7236\u76EE\u5F55\u300C${parent}\u300D\u4EE5\u540C\u65F6\u7D22\u5F15 pages/ \u4E0E journals/\u3002`;
  }
  return void 0;
}
function resolveCliGraphRoots(args, env = process.env, cwd = process.cwd()) {
  let rawCandidates = [];
  if (args.explicitRootFlag) {
    for (const item of args.rootsList) rawCandidates.push(...splitRootList(item));
    for (const item of args.roots) {
      const cleaned = cleanRawPath(item);
      if (cleaned.length > 0) rawCandidates.push(cleaned);
    }
    if (rawCandidates.length === 0) {
      throw new Error("\u663E\u5F0F\u4F20\u5165\u7684 --root / --roots \u4E3A\u7A7A\uFF0C\u8BF7\u63D0\u4F9B\u6709\u6548\u7684\u7B14\u8BB0\u5E93\u6839\u76EE\u5F55\u3002");
    }
  } else {
    const envList = env.BRI_ROOTS ? splitRootList(env.BRI_ROOTS) : [];
    const envSingle = env.BRI_ROOT ? cleanRawPath(env.BRI_ROOT) : "";
    const combined = [...envList];
    if (envSingle.length > 0) combined.push(envSingle);
    rawCandidates = combined.length > 0 ? combined : [cwd];
  }
  const roots = [];
  const seenKeys = /* @__PURE__ */ new Set();
  const skippedRoots = [];
  const warnings = [];
  for (const candidate of rawCandidates) {
    const resolved = path4.resolve(candidate);
    const kind = isExistingDirectory(resolved);
    if (kind === "missing") {
      skippedRoots.push({ root: resolved, reason: "\u76EE\u5F55\u4E0D\u5B58\u5728" });
      continue;
    }
    if (kind === "not-dir") {
      skippedRoots.push({ root: resolved, reason: "\u8DEF\u5F84\u4E0D\u662F\u76EE\u5F55\uFF08\u8BF7\u52FF\u628A\u5355\u4E2A\u6587\u4EF6\u4F20\u7ED9 --root\uFF09" });
      continue;
    }
    const key = canonicalRootKey(resolved);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    roots.push(resolved);
    const warn = checkSubdirMistake(resolved);
    if (warn) warnings.push(warn);
  }
  if (roots.length === 0) {
    const detail = skippedRoots.map((s) => `  - ${s.root}\uFF08${s.reason}\uFF09`).join("\n");
    throw new Error(`\u6CA1\u6709\u53EF\u7528\u7684\u56FE\u8C31\u6839\u76EE\u5F55\uFF1A
${detail}`);
  }
  return { roots, skippedRoots, warnings };
}
function resolveCachePathForRoot(root, allRootsCount, explicitCache) {
  const hash = hashGraphKey(canonicalRootKey(root));
  if (explicitCache && explicitCache.trim().length > 0) {
    const resolvedExplicit = path4.resolve(explicitCache);
    assertCachePathWritable(resolvedExplicit);
    if (allRootsCount <= 1) return resolvedExplicit;
    const parsed = path4.parse(resolvedExplicit);
    return path4.join(parsed.dir, `${parsed.name}-${hash}${parsed.ext || ".json"}`);
  }
  return path4.join(defaultCacheDir(), "graphs", `${hash}.json`);
}
function buildLoadNote(result) {
  return result.rebuilt ? `\u7D22\u5F15\u5DF2\u91CD\u5EFA\uFF1A${result.checked} \u4E2A\u6587\u4EF6\uFF0C${result.elapsedMs}ms` : result.changed > 0 ? `\u7D22\u5F15\u5DF2\u66F4\u65B0\uFF1A${result.changed} \u4E2A\u6587\u4EF6\u53D8\u66F4\uFF0C${result.elapsedMs}ms` : result.checked === 0 ? "\u7D22\u5F15\u547D\u4E2D\u7F13\u5B58" : `\u7D22\u5F15\u5DF2\u6821\u9A8C\uFF1A${result.checked} \u4E2A\u6587\u4EF6\u65E0\u53D8\u66F4\uFF0C${result.elapsedMs}ms`;
}
function refreshGraphContext(ctx, opts) {
  const prev = readIndex(ctx.cachePath);
  const ttlSeconds = parseNonNegativeNumber(opts.ttl, "--ttl", DEFAULT_TTL_MS / 1e3);
  const result = refreshIndex(ctx.root, prev, {
    ttlMs: ttlSeconds * 1e3,
    force: !!opts.fresh || !!opts.rebuild,
    excludeRoots: ctx.excludeRoots
  });
  if (!prev || result.checked > 0 || result.changed > 0 || result.rebuilt) {
    writeIndex(ctx.cachePath, result.index);
  }
  ctx.index = result.index;
  ctx.note = buildLoadNote(result);
  return ctx;
}
function loadGraphContexts(roots, opts, explicitCache) {
  const canonicalEntries = roots.map((root) => {
    const canonicalPath = resolveCanonicalPath(root);
    return { root, canonicalPath, canonicalKey: normalizeGraphKey(canonicalPath) };
  });
  const nameMap = buildGraphDisplayNameMap(roots);
  const ttlSeconds = parseNonNegativeNumber(opts.ttl, "--ttl", DEFAULT_TTL_MS / 1e3);
  const force = !!opts.fresh || !!opts.rebuild;
  return canonicalEntries.map((entry) => {
    const cachePath = resolveCachePathForRoot(entry.root, roots.length, explicitCache);
    const excludeRoots = canonicalEntries.filter(
      (other) => other.canonicalKey !== entry.canonicalKey && isPathWithinRoot(other.canonicalPath, entry.canonicalPath)
    ).map((other) => other.canonicalPath);
    const prev = readIndex(cachePath);
    const result = refreshIndex(entry.root, prev, {
      ttlMs: ttlSeconds * 1e3,
      force,
      excludeRoots
    });
    if (!prev || result.checked > 0 || result.changed > 0 || result.rebuilt) {
      writeIndex(cachePath, result.index);
    }
    return {
      root: entry.root,
      canonicalPath: entry.canonicalPath,
      canonicalKey: entry.canonicalKey,
      displayName: nameMap.get(normalizeGraphKey(entry.root)) ?? path4.basename(entry.root),
      cachePath,
      index: result.index,
      note: buildLoadNote(result),
      excludeRoots
    };
  });
}
function loadPartial(root, index, startRels, maxDepth) {
  const graph = new GraphIndex({ tabSize: 4 });
  const loaded = /* @__PURE__ */ new Set();
  let frontier = [...new Set(startRels)].filter((r) => r.length > 0);
  for (let depth = 0; depth <= maxDepth && frontier.length > 0; depth++) {
    const next = [];
    for (const rel of frontier) {
      if (loaded.has(rel)) continue;
      loaded.add(rel);
      let content;
      try {
        content = fs2.readFileSync(path4.join(root, rel), "utf8");
      } catch {
        continue;
      }
      graph.updateFile(rel, content);
      if (depth === maxDepth) continue;
      const parsed = graph.getParsedFile(rel);
      if (!parsed) continue;
      for (const hit of parsed.references) {
        for (const target of ownGet(index.ids, hit.uuid) ?? []) {
          if (!loaded.has(target)) next.push(target);
        }
      }
    }
    frontier = next;
  }
  return graph;
}
async function loadFull(root, excludeRoots) {
  const entries = walkMarkdown(root, { excludeRoots });
  const graph = new GraphIndex({ tabSize: 4 });
  const contents = /* @__PURE__ */ new Map();
  for (const e of entries) {
    try {
      contents.set(e.rel, fs2.readFileSync(e.abs, "utf8"));
    } catch {
    }
  }
  await graph.rebuild(
    entries.map((e) => e.rel),
    (rel) => Promise.resolve(contents.get(rel) ?? "")
  );
  return graph;
}

// cli-i18n.ts
var CLI_ZH_MESSAGES = {
  // ── graphFileRouter.ts（7 条）──
  "(not detected)": "\uFF08\u672A\u8BC6\u522B\uFF09",
  'Graph root "{0}" is not loaded. Currently indexed graph roots:\n  - {1}': "\u56FE\u8C31\u6839\u76EE\u5F55\u300C{0}\u300D\u672A\u52A0\u8F7D\u3002\u5F53\u524D\u5DF2\u7D22\u5F15\u7684\u56FE\u8C31\u6839\u76EE\u5F55\uFF1A\n  - {1}",
  'Path "{0}" is outside the specified graph root "{1}".': "\u8DEF\u5F84\u300C{0}\u300D\u4E0D\u5728\u6307\u5B9A\u7684\u56FE\u8C31\u6839\u76EE\u5F55\u300C{1}\u300D\u5185\u3002",
  "Cannot read file: {0}\nCheck that the path is correct. Currently indexed graph roots:\n  - {1}": "\u65E0\u6CD5\u8BFB\u53D6\u6587\u4EF6\uFF1A{0}\n\u8BF7\u68C0\u67E5\u8DEF\u5F84\u662F\u5426\u6B63\u786E\u3002\u5F53\u524D\u5DF2\u7D22\u5F15\u7684\u56FE\u8C31\u6839\u76EE\u5F55\uFF1A\n  - {1}",
  "Cannot read file: {0}\nCheck that the path is correct. The graph root is: {1}": "\u65E0\u6CD5\u8BFB\u53D6\u6587\u4EF6\uFF1A{0}\n\u8BF7\u68C0\u67E5\u8DEF\u5F84\u662F\u5426\u6B63\u786E\u3002\u56FE\u8C31\u6839\u76EE\u5F55\u662F\uFF1A{1}",
  'Relative path "{0}" matches files in multiple graphs. Pass an absolute path or specify graphRoot to disambiguate:\n{1}': "\u76F8\u5BF9\u8DEF\u5F84\u300C{0}\u300D\u540C\u65F6\u547D\u4E2D\u4E86\u591A\u4E2A\u56FE\u8C31\u91CC\u7684\u6587\u4EF6\uFF0C\u8BF7\u4F20\u5165\u7EDD\u5BF9\u8DEF\u5F84\u6216\u6307\u5B9A --graph \u6D88\u6B67\uFF1A\n{1}",
  'Cannot find "{0}" in any indexed graph. Check the path or pass an absolute path. Currently indexed graph roots:\n  - {1}': "\u5728\u4EFB\u4F55\u5DF2\u7D22\u5F15\u56FE\u8C31\u4E2D\u90FD\u627E\u4E0D\u5230\u300C{0}\u300D\u3002\u8BF7\u68C0\u67E5\u8DEF\u5F84\u6216\u4F20\u5165\u7EDD\u5BF9\u8DEF\u5F84\u3002\u5F53\u524D\u5DF2\u7D22\u5F15\u7684\u56FE\u8C31\u6839\u76EE\u5F55\uFF1A\n  - {1}",
  // ── cli-note-commands.ts 多图谱路由（4 条）──
  "No Tine graph is currently indexed.": "\u5F53\u524D\u6CA1\u6709\u5DF2\u7D22\u5F15\u7684\u56FE\u8C31\u3002",
  '"{0}" matches notes in multiple graphs. Please pass `graphRoot` to disambiguate:\n{1}': "\u300C{0}\u300D\u5728\u591A\u4E2A\u56FE\u8C31\u4E2D\u90FD\u547D\u4E2D\u4E86\u7B14\u8BB0\uFF0C\u8BF7\u4F20 --graph \u6D88\u6B67\uFF1A\n{1}",
  'Refused cross-graph query: relatedTo "{0}" belongs to graph "{1}", while inMoc "{2}" is in another graph ({3}).': "\u5DF2\u62D2\u7EDD\u8DE8\u56FE\u8C31\u67E5\u8BE2\uFF1A--related-to\u300C{0}\u300D\u5C5E\u4E8E\u56FE\u8C31\u300C{1}\u300D\uFF0C\u800C --in-moc\u300C{2}\u300D\u4F4D\u4E8E\u5176\u4ED6\u56FE\u8C31\uFF08{3}\uFF09\u3002",
  'Note or concept bridge "{0}" was not found in any scoped graph.': "\u5728\u76EE\u6807\u56FE\u8C31\u8303\u56F4\u5185\u627E\u4E0D\u5230\u7B14\u8BB0\u6216\u6982\u5FF5\u6865\u6881\u300C{0}\u300D\u3002",
  'MOC page "{0}" was not found in any scoped graph.': "\u5728\u76EE\u6807\u56FE\u8C31\u8303\u56F4\u5185\u627E\u4E0D\u5230\u76EE\u5F55\u9875\u300C{0}\u300D\u3002",
  // ── 跨笔记检索 12 个 core 模块（67 条）──
  "(output exceeded the {0} character limit and was truncated)": "\uFF08\u8F93\u51FA\u8D85\u8FC7 {0} \u5B57\u7B26\u4E0A\u9650\uFF0C\u5DF2\u622A\u65AD\uFF09",
  "Valid notes: {0}, tagged: {1}.": "\u6709\u6548\u7B14\u8BB0\uFF1A{0} \u7BC7\uFF0C\u5DF2\u6253\u6807\uFF1A{1} \u7BC7\u3002",
  "### Tag Outline": "### \u6807\u7B7E\u5927\u7EB2",
  "(no tags found)": "\uFF08\u672A\u53D1\u73B0\u6807\u7B7E\uFF09",
  "no topic page": "\u65E0\u540C\u540D\u9875",
  "placeholder page": "\u7A7A\u5360\u4F4D\u9875",
  "... ({0} more tag(s) omitted; increase limit to view all)": "\u2026\uFF08\u53E6\u6709 {0} \u4E2A\u6807\u7B7E\u672A\u5C55\u793A\uFF1B\u8C03\u5927 --limit \u67E5\u770B\u5168\u90E8\uFF09",
  "### Registered MOC Outline (for `inMoc`)": "### \u603B\u5165\u53E3\u4E0E\u5DF2\u767B\u8BB0\u76EE\u5F55\u9875\u5927\u7EB2\uFF08\u4F9B `--in-moc` \u4F7F\u7528\uFF09",
  "(no outline-assistant/moc-tree.md configured; pass any note name to `inMoc` for a single-level view)": "\uFF08\u5C1A\u672A\u914D\u7F6E outline-assistant/moc-tree.md\uFF1B\u53EF\u4F20\u4EFB\u610F\u7B14\u8BB0\u540D\u7ED9 `--in-moc` \u505A\u5355\u5C42\u67E5\u9605\uFF09",
  index: "\u603B\u5165\u53E3",
  "### Health Check": "### \u914D\u7F6E\u4F53\u68C0",
  "(output exceeded the {0} character limit; try lowering `limit` or specifying `graphRoot`)": "\uFF08\u8F93\u51FA\u8D85\u8FC7 {0} \u5B57\u7B26\u4E0A\u9650\uFF0C\u5DF2\u6309\u5B8C\u6574\u6761\u76EE\u6536\u53E3\uFF1B\u53EF\u8C03\u5C0F `--limit` \u6216\u6307\u5B9A `--graph`\uFF09",
  "Unregistered tags ({0}): {1}": "\u672A\u767B\u8BB0\u6807\u7B7E\uFF08{0}\uFF09\uFF1A{1}",
  "Unregistered tags: 0": "\u672A\u767B\u8BB0\u6807\u7B7E\uFF1A0",
  "Dangling tags in tag-tree.md ({0}): {1}": "tag-tree.md \u4E2D\u60AC\u7A7A\u6807\u7B7E\uFF08{0}\uFF09\uFF1A{1}",
  "Notes missing parent tags ({0}): {1}": "\u53EA\u5E26\u5B50\u4E0D\u5E26\u7236\uFF08{0} \u5904\uFF09\uFF1A{1}",
  'Suspected bad separators ({0}): {1} (use full-width comma "\uFF0C" to separate multiple tags; if it is one valid tag, register it in tag-tree.md to exempt it)': "\u7591\u4F3C\u8BEF\u7528\u5206\u9694\u7B26\uFF08{0}\uFF09\uFF1A{1}\uFF08\u591A\u6807\u7B7E\u8BF7\u7528\u5168\u89D2 `\uFF0C` \u5206\u9694\uFF1B\u82E5\u8FD9\u662F\u5355\u4E2A\u5408\u6CD5\u6807\u7B7E\uFF0C\u8BF7\u5728 `tag-tree.md` \u4E2D\u767B\u8BB0\u8C41\u514D\uFF09",
  "Case mismatches ({0}): {1}": "\u5927\u5C0F\u5199\u5DEE\u5F02\uFF08{0}\uFF09\uFF1A{1}",
  "Tag tree cycles: {0}": "\u6807\u7B7E\u6811\u5B58\u5728\u73AF\uFF1A{0}",
  "Missing index:: page in moc-tree.md: {0}": "moc-tree.md \u7684 index:: \u9875\u9762\u4E0D\u5B58\u5728\uFF1A{0}",
  "Missing pages in moc-tree.md ({0}): {1}": "moc-tree.md \u4E2D\u9875\u9762\u4E0D\u5B58\u5728\uFF08{0}\uFF09\uFF1A{1}",
  "Missing pages in moc-tree.md: 0": "moc-tree.md \u4E2D\u4E0D\u5B58\u5728\u7684\u76EE\u5F55\u9875\uFF1A0",
  "MOC tree cycles: {0}": "\u76EE\u5F55\u6811\u5B58\u5728\u73AF\uFF1A{0}",
  "No issues found.": "\u672A\u53D1\u73B0\u95EE\u9898\u3002",
  "(empty MOC)": "\uFF08\u7A7A\u76EE\u5F55\u9875\uFF09",
  "{0} concept link(s)": "{0} \u4E2A\u6982\u5FF5\u6865\u6881",
  "{0} note(s)": "{0} \u7BC7",
  MOC: "\u76EE\u5F55\u9875",
  "same-name topic page": "\u540C\u540D\u4E3B\u9898\u9875",
  'MOC \xB7 {0} entries, pass inMoc: "{1}" for skeleton': '\u76EE\u5F55\u9875 \xB7 \u542B {0} \u6761\uFF0C\u53EF\u4F20 `--in-moc "{1}"` \u770B\u9AA8\u67B6',
  "unregistered, {0} outlinks": "\u672A\u767B\u8BB0\uFF0C\u51FA\u94FE {0} \u7BC7",
  "concept bridge \xB7 {0} ref(s)": "\u6982\u5FF5\u6865\u6881 \xB7 {0} \u7BC7\u5F15\u7528",
  "tree mount": "\u76EE\u5F55\u6811\u6302\u8F7D",
  "also at {0} other place(s)": "\u53E6\u89C1 {0} \u5904",
  "Topic first-block preview: {0}": "\u4E3B\u9898\u9875\u9996\u5757\u9884\u89C8\uFF1A{0}",
  "Missing terms: {0}": "\u7F3A\u5C11\u8BCD\uFF1A{0}",
  "Please pass at least one filter to #noteFind:": "\u8BF7\u81F3\u5C11\u5411 `noteFind` \u4F20\u5165\u4E00\u4E2A\u7B5B\u9009\u6761\u4EF6\uFF1A",
  "`inMoc` (optionally with `query` / `tags`) \u2014 browse or search within a registered MOC.": "`--in-moc`\uFF08\u53EF\u9009\u53E0\u52A0 `--query` / `--tags`\uFF09\u2014 \u67E5\u770B\u76EE\u5F55\u9AA8\u67B6\u6216\u5728\u76EE\u5F55\u6811\u5185\u5206\u5C42\u68C0\u7D22\u3002",
  "`relatedTo` (note name/path or concept bridge) \u2014 find linked notes, cross-note block refs, siblings, shared tags & concept bridges.": "`--related-to`\uFF08\u7B14\u8BB0\u540D/\u8DEF\u5F84\u6216\u6982\u5FF5\u6865\u6881\u540D\uFF09\u2014 \u67E5\u627E\u4E92\u94FE\u3001\u8DE8\u9875\u5757\u5F15\u7528\u3001\u540C\u8282\u5144\u5F1F\u3001\u5171\u4EAB\u6807\u7B7E\u4E0E\u5171\u4EAB\u6982\u5FF5\u6865\u3002",
  '`tags` (strictly front-matter `tags::`, with `tagMode: "all" | "any"` and `includeChildren`).': "`--tags`\uFF08\u4E25\u683C\u53EA\u67E5\u524D\u8A00\u533A `tags::`\uFF0C\u652F\u6301 `--tag-mode all|any` \u4E0E `--include-children`\uFF09\u3002",
  "`query` (space-separated short terms, co-occurrence ranked).": "`--query`\uFF08\u7A7A\u683C\u5206\u9694\u77ED\u8BCD\uFF0C\u6309\u540C\u533A\u5171\u73B0\u6392\u5E8F\uFF09\u3002",
  "No matching result.": "\u672A\u627E\u5230\u5339\u914D\u7ED3\u679C\u3002",
  'MOC skeleton for "{0}":': "\u76EE\u5F55\u9875\u300C{0}\u300D\u9AA8\u67B6\uFF1A",
  'Concept bridge "[[{0}]]" (no page file yet) is referenced by {1} note(s), showing first {2}:': "\u6982\u5FF5\u6865\u6881\u300C[[{0}]]\u300D\uFF08\u672A\u5EFA\u9875\uFF09\u5171\u88AB {1} \u7BC7\u7B14\u8BB0\u5F15\u7528\uFF0C\u5F53\u524D\u663E\u793A\u524D {2} \u7BC7\uFF1A",
  'Concept bridge "[[{0}]]" (no page file yet) is referenced by {1} note(s):': "\u6982\u5FF5\u6865\u6881\u300C[[{0}]]\u300D\uFF08\u672A\u5EFA\u9875\uFF09\u88AB {1} \u7BC7\u7B14\u8BB0\u5F15\u7528\uFF1A",
  'Direct relations to "{0}" inside MOC "{1}": {2}, showing first {3}.': "\u300C{0}\u300D\u5728\u76EE\u5F55\u9875\u300C{1}\u300D\u5185\u7684\u76F4\u63A5\u5173\u8054\u5171 {2} \u7BC7\uFF0C\u5F53\u524D\u663E\u793A\u524D {3} \u7BC7\u3002",
  'Direct relations to "{0}" inside MOC "{1}": {2}.': "\u300C{0}\u300D\u5728\u76EE\u5F55\u9875\u300C{1}\u300D\u5185\u7684\u76F4\u63A5\u5173\u8054\uFF1A{2} \u7BC7\u3002",
  'Notes related to "{0}": {1}, showing first {2} (increase `limit` or add filters to narrow down).': "\u4E0E\u300C{0}\u300D\u76F8\u5173\u7684\u7B14\u8BB0\u5171 {1} \u7BC7\uFF0C\u5F53\u524D\u663E\u793A\u524D {2} \u7BC7\uFF08\u53EF\u8C03\u5927 `--limit` \u6216\u589E\u52A0\u7B5B\u9009\u6761\u4EF6\uFF09\u3002",
  'Notes related to "{0}": {1}.': "\u4E0E\u300C{0}\u300D\u76F8\u5173\u7684\u7B14\u8BB0\uFF1A{1} \u7BC7\u3002",
  "short note \xB7 {0} chars": "\u77ED\u9875 \xB7 {0} \u5B57",
  "Concept bridge ({0}, referenced by {1} note(s)); direct references are ranked first.": "\u6982\u5FF5\u6865\u6881\uFF08{0}\uFF0C\u88AB {1} \u7BC7\u7B14\u8BB0\u5F15\u7528\uFF09\uFF1B\u76F4\u63A5\u5F15\u7528\u5B83\u7684\u7B14\u8BB0\u5DF2\u7F6E\u9876\u3002",
  "Belongs to MOC: {0}": "\u6240\u5C5E\u9886\u57DF\u76EE\u5F55\uFF1A{0}",
  "This note appears isolated (no links, block refs, MOC siblings, shared tags, or concept bridges). Try `query` instead.": "\u8BE5\u7B14\u8BB0\u76EE\u524D\u8F83\u5B64\u7ACB\uFF08\u65E0\u94FE\u63A5\u3001\u5757\u5F15\u7528\u3001\u76EE\u5F55\u5144\u5F1F\u3001\u5171\u4EAB\u6807\u7B7E\u6216\u6982\u5FF5\u6865\uFF09\uFF0C\u5EFA\u8BAE\u6539\u7528 `--query` \u68C0\u7D22\u3002",
  'Fewer than 3 direct relations found. Skeleton of "{0}" is attached below:': "\u76F4\u63A5\u5173\u8054\u4E0D\u8DB3 3 \u7BC7\uFF0C\u5DF2\u987A\u624B\u9644\u4E0A\u76EE\u5F55\u9875\u300C{0}\u300D\u7684\u7CBE\u7B80\u9AA8\u67B6\uFF1A",
  ' inside MOC "{0}"': "\uFF08\u76EE\u5F55\u9875\u300C{0}\u300D\u5185\uFF09",
  "Found {0} note(s){1}, showing first {2} (increase `limit` or add filters to narrow down).": "\u627E\u5230 {0} \u7BC7\u7B14\u8BB0{1}\uFF0C\u5F53\u524D\u663E\u793A\u524D {2} \u7BC7\uFF08\u53EF\u8C03\u5927 `--limit` \u6216\u589E\u52A0\u7B5B\u9009\u6761\u4EF6\uFF09\u3002",
  "Found {0} note(s){1}.": "\u627E\u5230 {0} \u7BC7\u7B14\u8BB0{1}\u3002",
  'Note: the starting MOC page "{0}" itself also matches the query in its body.': "\u63D0\u793A\uFF1A\u8D77\u70B9\u76EE\u5F55\u9875\u300C{0}\u300D\u81EA\u8EAB\u6B63\u6587\u4E5F\u547D\u4E2D\u4E86\u67E5\u8BE2\u8BCD\u3002",
  "Note: MOC traversal hit the 500-node budget; add more keywords or lower `maxMocDepth`.": "\u63D0\u793A\uFF1A\u76EE\u5F55\u9012\u5F52\u5DF2\u8FBE 500 \u8282\u70B9\u9884\u7B97\u4E0A\u9650\uFF1B\u8BF7\u52A0\u8BCD\u7F29\u5708\u6216\u8C03\u5C0F `--moc-depth`\u3002",
  "Matching concept bridges:": "\u547D\u4E2D\u7684\u6982\u5FF5\u6865\u6881\uFF1A",
  "no page file yet": "\u672A\u5EFA\u9875",
  "{0} ref(s)": "{0} \u7BC7\u5F15\u7528",
  "No exact matches found.": "\u672A\u627E\u5230\u5B8C\u5168\u5339\u914D\u7684\u7B14\u8BB0\u3002",
  "Did you mean tag(s): {0}?": "\u4F60\u662F\u4E0D\u662F\u60F3\u67E5\u6807\u7B7E\uFF1A{0}\uFF1F",
  "Partial matches (consider splitting Chinese terms with spaces):": "\u4EC5\u547D\u4E2D\u90E8\u5206\u8BCD\u7684\u5019\u9009\uFF08\u5EFA\u8BAE\u7528\u7A7A\u683C\u62C6\u77ED\u8BCD\uFF09\uFF1A",
  "({0} more note(s) matched only via ancestor MOC name; add keywords to narrow down.)": "\uFF08\u53E6\u6709 {0} \u7BC7\u4EC5\u56E0\u7956\u5148\u76EE\u5F55\u540D\u7EE7\u627F\u547D\u4E2D\uFF0C\u5EFA\u8BAE\u52A0\u8BCD\u7F29\u5708\u6216\u67E5\u770B\u76EE\u5F55\u9AA8\u67B6\u3002\uFF09",
  "(output exceeded the {0} character limit; try lowering `limit` or adding filters)": "\uFF08\u8F93\u51FA\u8D85\u8FC7 {0} \u5B57\u7B26\u4E0A\u9650\uFF0C\u5DF2\u6309\u5B8C\u6574\u6761\u76EE\u6536\u53E3\uFF1B\u53EF\u8C03\u5C0F `--limit` \u6216\u589E\u52A0\u7B5B\u9009\u6761\u4EF6\uFF09",
  "Note: passing only `inMoc` returns skeleton counts (`maxMocDepth` only controls directory recursion, not a full note list). To list notes inside, add `query`/`tags`, use `relatedTo`, or read the MOC page directly.": "\u63D0\u793A\uFF1A\u5355\u4F20 `--in-moc` \u53EA\u8FD4\u56DE\u9AA8\u67B6\u8BA1\u6570\uFF08`--moc-depth` \u4EC5\u63A7\u5236\u76EE\u5F55\u9012\u5F52\u6DF1\u5EA6\uFF0C\u4E0D\u4F1A\u5C55\u5F00\u7BC7\u76EE\u5217\u8868\uFF09\u3002\u8981\u5217\u76EE\u5F55\u5185\u5177\u4F53\u7B14\u8BB0\u8BF7\u53E0\u52A0 `--query`/`--tags`\u3001\u7528 `--related-to`\uFF0C\u6216\u76F4\u63A5\u8BFB\u8BE5\u76EE\u5F55\u9875\u3002"
};
function interpolate2(message, args) {
  if (args.length === 0) return message;
  return message.replace(/\{(\d+)\}/g, (placeholder, index) => {
    const value = args[Number(index)];
    return value === void 0 ? placeholder : String(value);
  });
}
function installCliTranslator() {
  setTranslator((message, ...args) => {
    const template = Object.hasOwn(CLI_ZH_MESSAGES, message) ? CLI_ZH_MESSAGES[message] : message;
    return interpolate2(template, args);
  });
}

// cli-note-commands.ts
var fs5 = __toESM(require("node:fs"));
var path9 = __toESM(require("node:path"));

// src/core/noteLinks.ts
var path6 = __toESM(require("node:path"));

// src/core/noteSignals.ts
var path5 = __toESM(require("node:path"));

// src/core/hiddenProperties.ts
var DEFAULT_HIDDEN_PROPERTIES = [
  "id",
  "custom-id",
  "background-color",
  "heading",
  "collapsed",
  "created-at",
  "updated-at",
  "last-modified-at",
  "query-table",
  "query-properties",
  "query-sort-by",
  "query-sort-desc",
  "ls-type",
  "hl-type",
  "hl-page",
  "hl-stamp",
  "hl-color",
  "logseq.macro-name",
  "logseq.macro-arguments",
  "logseq.order-list-type",
  "logseq.tldraw.page",
  "logseq.tldraw.shape",
  "todo",
  "doing",
  "now",
  "later",
  "done",
  "card-last-interval",
  "card-repeats",
  "card-last-reviewed",
  "card-next-schedule",
  "card-ease-factor",
  "card-last-score"
];
function normalizePropertyKey(key) {
  return key.trim().toLowerCase().replace(/[\s_]/g, "-");
}
function buildHiddenPropertySet(keys) {
  return new Set(keys.map(normalizePropertyKey));
}

// src/core/pageTags.ts
var PAGE_TAGS_LINE_REGEX = /^\s*tags::[ \t]*(.*)$/i;
var SUSPECTED_BAD_SEPARATOR_REGEX = /[、;；|\s]+/;
function normalizeTagName(raw) {
  let value = raw.trim();
  while (value.length >= 2 && (value.startsWith('"') && value.endsWith('"') || value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim();
  }
  if (value.startsWith("#")) {
    value = value.replace(/^#+/, "").trim();
  }
  while (value.startsWith("[[") && value.endsWith("]]") && value.length > 4) {
    value = value.slice(2, -2).trim();
  }
  if (value.startsWith("#")) {
    value = value.replace(/^#+/, "").trim();
  }
  return value.trim();
}
function toTagKey(tag) {
  return normalizeTagName(tag).toLowerCase();
}
function splitTagValue(rawValue) {
  const parts = rawValue.split(/[,，]/);
  const result = [];
  const seen = /* @__PURE__ */ new Set();
  for (const part of parts) {
    const normalized = normalizeTagName(part);
    if (!normalized) {
      continue;
    }
    const key = normalized.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(normalized);
  }
  return result;
}
function parsePageTags(parsed) {
  const result = [];
  const seen = /* @__PURE__ */ new Set();
  for (const line of parsed.pageProperties) {
    const match = PAGE_TAGS_LINE_REGEX.exec(line);
    if (!match) {
      continue;
    }
    const value = match[1] ?? "";
    for (const tag of splitTagValue(value)) {
      const key = tag.toLowerCase();
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      result.push(tag);
    }
  }
  return result;
}
function hasSuspectedBadSeparator(tag, knownTagKeys) {
  const normalized = normalizeTagName(tag);
  if (!normalized) {
    return false;
  }
  if (knownTagKeys && knownTagKeys.has(normalized.toLowerCase())) {
    return false;
  }
  return SUSPECTED_BAD_SEPARATOR_REGEX.test(normalized);
}

// src/core/pageTitle.ts
var PAGE_TITLE_LINE_REGEX = /^\s*title::[ \t]*(.*)$/i;
function getPageTitle(parsed) {
  for (const line of parsed.pageProperties) {
    const match = PAGE_TITLE_LINE_REGEX.exec(line);
    const value = match?.[1]?.trim();
    if (value) {
      return value;
    }
  }
  return void 0;
}

// src/core/refText.ts
function stripReferenceMarks(text) {
  return text.replace(/\{\{\s*embed\s*\(\(\s*[^\s()]{20,}\s*\)\)\s*\}\}/gi, "").replace(/\(\(\s*[^\s()]{20,}\s*\)\)/g, "").trim();
}

// src/core/noteSignals.ts
var ASSISTANT_DIR_NAME = "outline-assistant";
var signalCache = /* @__PURE__ */ new WeakMap();
function isAssistantConfigPath(filePath, graphRoot, platform = process.platform) {
  if (graphRoot) {
    if (!isPathWithinRoot(filePath, graphRoot, platform)) {
      return false;
    }
    const pathApi = platform === "win32" ? path5.win32 : path5.posix;
    const rel = pathApi.relative(
      platform === "win32" ? graphRoot.toLowerCase() : graphRoot,
      platform === "win32" ? filePath.toLowerCase() : filePath
    ).replace(/\\/g, "/").toLowerCase();
    return rel === ASSISTANT_DIR_NAME || rel.startsWith(`${ASSISTANT_DIR_NAME}/`);
  }
  const normalized = filePath.replace(/\\/g, "/").toLowerCase();
  return normalized.includes(`/${ASSISTANT_DIR_NAME}/`) || normalized.startsWith(`${ASSISTANT_DIR_NAME}/`);
}
function normalizePageKey(name) {
  return name.trim().replace(/___/g, "/").replace(/\\/g, "/").toLowerCase();
}
function extractFileStem(filePath) {
  const base = path5.basename(filePath);
  const withoutExt = base.toLowerCase().endsWith(".md") ? base.slice(0, -3) : base;
  return withoutExt.replace(/___/g, "/");
}
function cleanBreadcrumbText(text) {
  return stripReferenceMarks(text).replace(/\[\[\s*[$_][A-Za-z0-9_-]+\s*\]\]\s*==([\s\S]*?)==/g, "$1").replace(/\[\[\s*[$_][A-Za-z0-9_-]+\s*\]\]/g, "").replace(/\[\[([^[\]]+)\]\]/g, (_, inner) => {
    const pipeIdx = inner.indexOf("|");
    if (pipeIdx >= 0) {
      return inner.slice(pipeIdx + 1).trim();
    }
    const hashIdx = inner.indexOf("#");
    return (hashIdx >= 0 ? inner.slice(0, hashIdx) : inner).trim();
  }).replace(/==([^=]+)==/g, "$1").replace(/\s+/g, " ").trim();
}
function parseWikiTarget(rawInner) {
  let target = rawInner.trim();
  if (!target || target.startsWith("$") || target.startsWith("_") || target.startsWith("#")) {
    return void 0;
  }
  const pipeIdx = target.indexOf("|");
  if (pipeIdx >= 0) {
    target = target.slice(0, pipeIdx).trim();
  }
  const hashIdx = target.indexOf("#");
  if (hashIdx >= 0) {
    target = target.slice(0, hashIdx).trim();
  }
  if (!target || target.startsWith("$") || target.startsWith("_")) {
    return void 0;
  }
  return target;
}
function extractInlineNote(line, afterIndex) {
  const rest = line.slice(afterIndex).trim();
  if (!rest) {
    return void 0;
  }
  const parenMatch = /^[（(]([^）)]+)[）)]/.exec(rest);
  if (parenMatch && parenMatch[1]) {
    return parenMatch[1].trim();
  }
  if (rest.startsWith("[[") || rest.startsWith("((")) {
    return void 0;
  }
  const cleaned = cleanBreadcrumbText(rest.replace(/^[:：—–-]+\s*/, ""));
  return cleaned && cleaned.length <= 60 ? cleaned : void 0;
}
function detectSystemPage(pageProperties) {
  for (const line of pageProperties) {
    const idx = line.indexOf("::");
    if (idx <= 0) {
      continue;
    }
    const key = normalizePropertyKey(line.slice(0, idx));
    const value = line.slice(idx + 2).trim().toLowerCase();
    if ((key === "tine/favorites" || key === "tine.tag-table") && value === "true") {
      return true;
    }
  }
  return false;
}
function detectPlaceholder(parsed) {
  if (parsed.blocks.length === 0) {
    return true;
  }
  for (const block of parsed.blocks) {
    const firstLine = block.ownLines[0] ?? "";
    const info = parseSourceBlockLine(firstLine);
    if (info) {
      if (info.content.trim().length > 0) {
        return false;
      }
    } else if (!isBlankLine(firstLine)) {
      return false;
    }
    for (let i = 1; i < block.ownLines.length; i++) {
      if (!isBlankLine(block.ownLines[i] ?? "")) {
        return false;
      }
    }
  }
  return true;
}
var DEFAULT_BODY_SKIP_PROPS = buildHiddenPropertySet([
  ...DEFAULT_HIDDEN_PROPERTIES,
  "id",
  "collapsed",
  "heading"
]);
function computeBodyCharCount(parsed, isPlaceholder) {
  if (isPlaceholder) {
    return 0;
  }
  let total = 0;
  let fence = null;
  for (const block of parsed.blocks) {
    for (const rawLine of block.ownLines) {
      if (fence) {
        if (isClosingFence(rawLine, fence)) {
          fence = null;
        }
        continue;
      }
      const opening = getOpeningFenceState(rawLine);
      if (opening) {
        fence = opening;
        continue;
      }
      if (isBlankLine(rawLine)) {
        continue;
      }
      const propMatch = /^\s*([A-Za-z0-9_./-]+)::(?:\s|$)/.exec(rawLine);
      if (propMatch && propMatch[1] && DEFAULT_BODY_SKIP_PROPS.has(normalizePropertyKey(propMatch[1]))) {
        continue;
      }
      const stripped = rawLine.replace(/^[ \t]*-[ \t]*/, "").replace(/\[\[\s*[$_][A-Za-z0-9_-]+\s*\]\]/g, "").replace(/==/g, "").replace(/\s+/g, "");
      total += stripped.length;
    }
  }
  return total;
}
function buildLineToBlockIndex(parsed) {
  const map = new Array(parsed.lines.length).fill(-1);
  for (let i = 0; i < parsed.blocks.length; i++) {
    const block = parsed.blocks[i];
    if (!block) {
      continue;
    }
    for (let offset = 0; offset < block.ownLines.length; offset++) {
      const lineNum = block.startLine + offset;
      if (lineNum >= 0 && lineNum < map.length) {
        map[lineNum] = i;
      }
    }
  }
  return map;
}
function getFileNoteSignals(parsed) {
  const cached = signalCache.get(parsed);
  if (cached) {
    return cached;
  }
  const wikiLinks = [];
  const lineToBlock = buildLineToBlockIndex(parsed);
  let fence = null;
  for (let lineNum = 0; lineNum < parsed.lines.length; lineNum++) {
    const line = parsed.lines[lineNum] ?? "";
    if (fence) {
      if (isClosingFence(line, fence)) {
        fence = null;
      }
      continue;
    }
    const opening = getOpeningFenceState(line);
    if (opening) {
      fence = opening;
      continue;
    }
    let pos = 0;
    while (pos < line.length) {
      if (line[pos] === "`") {
        pos = skipInlineCodeSpan(line, pos);
        continue;
      }
      if (line[pos] === "[" && line[pos + 1] === "[") {
        const closeIdx = line.indexOf("]]", pos + 2);
        if (closeIdx === -1) {
          break;
        }
        const inner = line.slice(pos + 2, closeIdx);
        if (!inner.includes("[")) {
          const targetName = parseWikiTarget(inner);
          if (targetName) {
            wikiLinks.push({
              targetName,
              targetKey: normalizePageKey(targetName),
              line: lineNum,
              blockIndex: lineToBlock[lineNum] ?? -1,
              note: extractInlineNote(line, closeIdx + 2)
            });
          }
        }
        pos = closeIdx + 2;
        continue;
      }
      pos += 1;
    }
  }
  const refUuids = /* @__PURE__ */ new Set();
  for (const ref of parsed.references) {
    refUuids.add(ref.uuid.toLowerCase());
  }
  const isPlaceholder = detectPlaceholder(parsed);
  const signals = {
    tags: parsePageTags(parsed),
    title: getPageTitle(parsed),
    wikiLinks,
    refUuids,
    isPlaceholder,
    bodyCharCount: computeBodyCharCount(parsed, isPlaceholder),
    isSystemPage: detectSystemPage(parsed.pageProperties),
    fileStem: extractFileStem(parsed.path)
  };
  signalCache.set(parsed, signals);
  return signals;
}

// src/core/noteLinks.ts
var CONCEPT_BRIDGE_MIN_REFS = 3;
var CONCEPT_BRIDGE_MAX_BODY_CHARS = 150;
function addEdge(map, from, to) {
  let set = map.get(from);
  if (!set) {
    set = /* @__PURE__ */ new Set();
    map.set(from, set);
  }
  set.add(to);
}
function buildGraphLinkSnapshot(graphRoot, index, overrides, filterFile) {
  const mergedFiles = /* @__PURE__ */ new Map();
  for (const filePath of index.listFiles()) {
    if (isAssistantConfigPath(filePath, graphRoot)) {
      continue;
    }
    const parsed = index.getParsedFile(filePath);
    if (parsed) {
      mergedFiles.set(normalizeGraphKey(filePath), parsed);
    }
  }
  if (overrides) {
    for (const [filePath, parsed] of overrides.entries()) {
      if (isAssistantConfigPath(filePath, graphRoot)) {
        continue;
      }
      if (filterFile && !filterFile(filePath)) {
        continue;
      }
      mergedFiles.set(normalizeGraphKey(filePath), parsed);
    }
  }
  const pagesByKey = /* @__PURE__ */ new Map();
  const pageNameMap = /* @__PURE__ */ new Map();
  for (const [pathKey, parsed] of mergedFiles.entries()) {
    const signals = getFileNoteSignals(parsed);
    const pageName = signals.title || signals.fileStem;
    const page = {
      path: parsed.path,
      pathKey,
      parsed,
      signals,
      pageName,
      isValidNote: !signals.isPlaceholder && !signals.isSystemPage
    };
    pagesByKey.set(pathKey, page);
    const stemKey = normalizePageKey(signals.fileStem);
    const rawBase = path6.basename(parsed.path);
    const rawStemKey = (rawBase.toLowerCase().endsWith(".md") ? rawBase.slice(0, -3) : rawBase).toLowerCase();
    const relKey = path6.relative(graphRoot, parsed.path).replace(/\\/g, "/").toLowerCase();
    if (!pageNameMap.has(stemKey)) {
      pageNameMap.set(stemKey, pathKey);
    }
    if (!pageNameMap.has(rawStemKey)) {
      pageNameMap.set(rawStemKey, pathKey);
    }
    if (signals.title) {
      const titleKey = normalizePageKey(signals.title);
      if (!pageNameMap.has(titleKey)) {
        pageNameMap.set(titleKey, pathKey);
      }
    }
    pageNameMap.set(relKey, pathKey);
    pageNameMap.set(pathKey, pathKey);
  }
  const uuidOwners = /* @__PURE__ */ new Map();
  for (const [pathKey, page] of pagesByKey.entries()) {
    for (const uuid of page.parsed.blocksById.keys()) {
      addEdge(uuidOwners, uuid.toLowerCase(), pathKey);
    }
  }
  const outLinks = /* @__PURE__ */ new Map();
  const inLinks = /* @__PURE__ */ new Map();
  const ghostConcepts = /* @__PURE__ */ new Map();
  const ghostConceptInLinks = /* @__PURE__ */ new Map();
  const pageGhostConcepts = /* @__PURE__ */ new Map();
  const pageRefOut = /* @__PURE__ */ new Map();
  const pageRefIn = /* @__PURE__ */ new Map();
  for (const [sourceKey, page] of pagesByKey.entries()) {
    for (const link of page.signals.wikiLinks) {
      const targetPathKey = pageNameMap.get(link.targetKey);
      if (targetPathKey) {
        if (targetPathKey !== sourceKey) {
          addEdge(outLinks, sourceKey, targetPathKey);
          addEdge(inLinks, targetPathKey, sourceKey);
        }
      } else {
        if (!ghostConcepts.has(link.targetKey)) {
          ghostConcepts.set(link.targetKey, link.targetName);
        }
        addEdge(ghostConceptInLinks, link.targetKey, sourceKey);
        addEdge(pageGhostConcepts, sourceKey, link.targetKey);
      }
    }
    for (const uuid of page.signals.refUuids) {
      const owners = uuidOwners.get(uuid);
      if (!owners) {
        continue;
      }
      for (const targetKey of owners) {
        if (targetKey !== sourceKey) {
          addEdge(pageRefOut, sourceKey, targetKey);
          addEdge(pageRefIn, targetKey, sourceKey);
        }
      }
    }
  }
  const conceptBridges = /* @__PURE__ */ new Map();
  const conceptBridgeInLinks = /* @__PURE__ */ new Map();
  const pageConceptBridges = /* @__PURE__ */ new Map();
  const pageToConceptBridgeKey = /* @__PURE__ */ new Map();
  const registerBridge = (info, owners) => {
    conceptBridges.set(info.bridgeKey, info);
    conceptBridgeInLinks.set(info.bridgeKey, owners);
    for (const ownerKey of owners) {
      addEdge(pageConceptBridges, ownerKey, info.bridgeKey);
    }
    if (info.pathKey) {
      pageToConceptBridgeKey.set(info.pathKey, info.bridgeKey);
    }
  };
  for (const [conceptKey, owners] of ghostConceptInLinks.entries()) {
    if (owners.size === 0) {
      continue;
    }
    registerBridge(
      {
        bridgeKey: `c:${conceptKey}`,
        display: ghostConcepts.get(conceptKey) ?? conceptKey,
        status: "missing",
        refCount: owners.size,
        bodyCharCount: 0
      },
      owners
    );
  }
  for (const [pathKey, page] of pagesByKey.entries()) {
    if (page.signals.isSystemPage) {
      continue;
    }
    const owners = inLinks.get(pathKey);
    if (!owners || owners.size === 0) {
      continue;
    }
    const isPlaceholderBridge = page.signals.isPlaceholder;
    const isShortBridge = !isPlaceholderBridge && page.signals.bodyCharCount <= CONCEPT_BRIDGE_MAX_BODY_CHARS && owners.size >= CONCEPT_BRIDGE_MIN_REFS;
    if (!isPlaceholderBridge && !isShortBridge) {
      continue;
    }
    registerBridge(
      {
        bridgeKey: `p:${pathKey}`,
        display: page.pageName,
        status: isPlaceholderBridge ? "placeholder" : "short",
        refCount: owners.size,
        bodyCharCount: page.signals.bodyCharCount,
        pathKey
      },
      owners
    );
  }
  return {
    graphRoot,
    pagesByKey,
    pageNameMap,
    outLinks,
    inLinks,
    ghostConcepts,
    ghostConceptInLinks,
    pageGhostConcepts,
    conceptBridges,
    conceptBridgeInLinks,
    pageConceptBridges,
    pageToConceptBridgeKey,
    pageRefOut,
    pageRefIn
  };
}
function resolvePageSelector(snapshot, selector) {
  const trimmed = selector.trim().replace(/^["']+|["']+$/g, "");
  if (!trimmed) {
    return void 0;
  }
  const unwrapped = trimmed.startsWith("[[") && trimmed.endsWith("]]") && trimmed.length > 4 ? trimmed.slice(2, -2).trim() : trimmed;
  const key = normalizePageKey(unwrapped);
  const direct = snapshot.pageNameMap.get(key);
  if (direct) {
    return snapshot.pagesByKey.get(direct);
  }
  const absKey = normalizeGraphKey(
    path6.isAbsolute(unwrapped) ? unwrapped : path6.join(snapshot.graphRoot, unwrapped)
  );
  const byAbs = snapshot.pagesByKey.get(absKey);
  if (byAbs) {
    return byAbs;
  }
  if (!key.endsWith(".md")) {
    const inPages = snapshot.pageNameMap.get(`pages/${key}.md`);
    if (inPages) {
      return snapshot.pagesByKey.get(inPages);
    }
  }
  return void 0;
}

// src/core/render.ts
var PROPERTY_LINE_REGEX = /^\s*([A-Za-z0-9_./-]+)::(?:\s|$)/;
function isHiddenPropertyLine(line, hidden) {
  const match = line.match(PROPERTY_LINE_REGEX);
  if (!match || !match[1]) {
    return false;
  }
  return hidden.has(normalizePropertyKey(match[1]));
}
function normalizeContinuation(line, baseIndentColumns, tabSize) {
  const match = line.match(/^[ \t]*/);
  const leading = match ? match[0] : "";
  const rest = line.slice(leading.length);
  const columns = measureIndentColumns(leading, tabSize);
  if (columns <= baseIndentColumns) {
    return rest;
  }
  return " ".repeat(columns - baseIndentColumns) + rest;
}
function getBlockTitle(blockLine) {
  const info = parseSourceBlockLine(blockLine);
  if (info) {
    return info.content.trim();
  }
  return blockLine.trim();
}
function stripHeadingMarks(title) {
  return title.replace(/^#{1,6}[ \t]+/, "");
}
function emitBlock(parsed, blockIndex, depth, isRoot, options, out, size) {
  const block = parsed.blocks[blockIndex];
  if (!block) {
    return;
  }
  if (size) {
    size.lines += block.ownLines.length;
    for (const line of block.ownLines) {
      size.chars += line.length;
    }
  }
  const prefix = " ".repeat(depth * options.indentUnit);
  const rawTitle = getBlockTitle(block.ownLines[0] ?? "");
  const title = options.stripHeadingMarks ? stripHeadingMarks(rawTitle) : rawTitle;
  out.push((isRoot ? prefix + title : `${prefix}- ${title}`).trimEnd());
  if (!options.compact) {
    for (let index = 1; index < block.ownLines.length; index++) {
      const line = block.ownLines[index] ?? "";
      if (isHiddenPropertyLine(line, options.hidden)) {
        continue;
      }
      if (line.trim() === "") {
        out.push("");
        continue;
      }
      out.push(prefix + normalizeContinuation(line, block.indent, options.tabSize));
    }
  }
  if (!options.includeChildren) {
    return;
  }
  for (const childIndex of block.children) {
    emitBlock(parsed, childIndex, depth + 1, false, options, out, size);
  }
}
function resolveRenderOptions(options) {
  return {
    includeChildren: options.includeChildren ?? true,
    compact: options.compact ?? false,
    tabSize: options.tabSize ?? 4,
    indentUnit: options.indentUnit ?? 2,
    hidden: buildHiddenPropertySet(options.hideProperties ?? DEFAULT_HIDDEN_PROPERTIES),
    stripHeadingMarks: options.stripHeadingMarks ?? false
  };
}
function renderBlockTreeWithSize(parsed, blockIndex, options = {}) {
  const resolved = resolveRenderOptions(options);
  const out = [];
  const size = { lines: 0, chars: 0 };
  emitBlock(parsed, blockIndex, 0, true, resolved, out, size);
  while (out.length > 0 && (out[out.length - 1] ?? "").trim() === "") {
    out.pop();
  }
  return { text: out.join("\n"), size };
}
function measureSubtree(parsed, blockIndex) {
  let lines = 0;
  let chars = 0;
  const walk = (index) => {
    const block = parsed.blocks[index];
    if (!block) {
      return;
    }
    lines += block.ownLines.length;
    for (const line of block.ownLines) {
      chars += line.length;
    }
    for (const childIndex of block.children) {
      walk(childIndex);
    }
  };
  walk(blockIndex);
  return { lines, chars };
}

// src/core/blockPath.ts
function buildBlockAncestorTitles(parsed, blockIndex, options = {}) {
  const stripHeading = options.stripHeading !== false;
  const titles = [];
  const visited = /* @__PURE__ */ new Set();
  let current2 = options.includeSelf ? blockIndex : parsed.blocks[blockIndex]?.parent ?? -1;
  while (current2 >= 0 && !visited.has(current2)) {
    visited.add(current2);
    const block = parsed.blocks[current2];
    if (!block) {
      break;
    }
    const raw = getBlockTitle(block.ownLines[0] ?? "");
    const withoutRefs = stripReferenceMarks(raw);
    const title = stripHeading ? stripHeadingMarks(withoutRefs) : withoutRefs;
    if (title.length > 0) {
      titles.unshift(title);
    }
    current2 = block.parent;
  }
  if (options.maxDepth !== void 0 && options.maxDepth > 0 && titles.length > options.maxDepth) {
    return titles.slice(titles.length - options.maxDepth);
  }
  return titles;
}
function buildBlockPath(parsed, blockIndex, options = {}) {
  const titles = buildBlockAncestorTitles(parsed, blockIndex, {
    includeSelf: options.includeSelf,
    maxDepth: options.maxDepth,
    stripHeading: options.stripHeading
  });
  return titles.join(options.separator ?? " \u203A ");
}

// src/core/mocScoring.ts
function buildMocSkeleton(snapshot, mocIndex, mocPathKey) {
  const page = snapshot.pagesByKey.get(mocPathKey);
  if (!page) {
    return [];
  }
  const entries = mocIndex.entriesByMoc.get(mocPathKey) ?? extractMocEntries(page, snapshot, mocIndex.registeredMocKeys);
  const sectionTitles = /* @__PURE__ */ new Set();
  for (const entry of entries) {
    const topSection = entry.sectionPath.split(" \u203A ")[0]?.trim();
    if (topSection) {
      sectionTitles.add(topSection.toLowerCase());
    }
  }
  const sectionMap = /* @__PURE__ */ new Map();
  for (const entry of entries) {
    const rawTop = entry.sectionPath.split(" \u203A ")[0]?.trim();
    if (!rawTop && sectionTitles.has(entry.label.toLowerCase())) {
      continue;
    }
    const topSection = rawTop || "\uFF08\u9876\u5C42\uFF09";
    let section = sectionMap.get(topSection);
    if (!section) {
      section = { title: topSection, validNoteCount: 0, conceptCount: 0, subMocs: [] };
      sectionMap.set(topSection, section);
    }
    if (entry.conceptKey) {
      section.conceptCount += 1;
      continue;
    }
    if (!entry.targetPathKey) {
      continue;
    }
    const targetPage = snapshot.pagesByKey.get(entry.targetPathKey);
    if (targetPage?.isValidNote) {
      section.validNoteCount += 1;
    }
    if (entry.isRegisteredMoc && targetPage) {
      const subEntries = mocIndex.entriesByMoc.get(entry.targetPathKey) ?? [];
      const subValidCount = subEntries.filter((sub) => {
        if (!sub.targetPathKey) {
          return false;
        }
        return snapshot.pagesByKey.get(sub.targetPathKey)?.isValidNote ?? false;
      }).length;
      section.subMocs.push({
        name: targetPage.pageName,
        validNoteCount: subValidCount,
        pathKey: entry.targetPathKey
      });
    }
  }
  return [...sectionMap.values()];
}
function computeMocSiblingScores(mocIndex, targetPathKey) {
  const result = /* @__PURE__ */ new Map();
  for (const entries of mocIndex.entriesByMoc.values()) {
    const targetEntries = entries.filter((e) => e.targetPathKey === targetPathKey);
    if (targetEntries.length === 0) {
      continue;
    }
    for (const te of targetEntries) {
      const siblings = entries.filter(
        (e) => e.targetPathKey && e.targetPathKey !== targetPathKey && (te.parentBlockIndex >= 0 && e.parentBlockIndex === te.parentBlockIndex || te.blockIndex >= 0 && e.blockIndex === te.blockIndex)
      );
      if (siblings.length === 0) {
        continue;
      }
      const weight = Math.max(10, Math.round(40 / Math.log2(siblings.length + 2)));
      for (const sib of siblings) {
        const key = sib.targetPathKey;
        const prev = result.get(key);
        if (!prev || weight > prev.score) {
          result.set(key, {
            score: weight,
            reason: te.sectionPath ? `\u540C\u8282\u5144\u5F1F: ${te.sectionPath}` : "\u540C\u76EE\u5F55\u9875\u5E76\u5217"
          });
        }
      }
    }
  }
  return result;
}
function scoreMocTraversedItem(item, terms, bodyMatchesTerm) {
  const labelLower = item.entry.label.toLowerCase();
  const notesLower = item.entry.notes.join(" ").toLowerCase();
  const parentLower = item.entry.parentSection.toLowerCase();
  const ancestorLower = `${item.entry.sectionPath} ${item.ancestorMocs.join(" ")}`.toLowerCase();
  let total = 0;
  let matchedTerms = 0;
  let bestTier = 99;
  let onlyAncestor = true;
  for (const term of terms) {
    if (labelLower === term) {
      total += 100;
      matchedTerms += 1;
      bestTier = Math.min(bestTier, 1);
      onlyAncestor = false;
    } else if (labelLower.includes(term)) {
      total += 80;
      matchedTerms += 1;
      bestTier = Math.min(bestTier, 1);
      onlyAncestor = false;
    } else if (notesLower.includes(term)) {
      total += 65;
      matchedTerms += 1;
      bestTier = Math.min(bestTier, 2);
      onlyAncestor = false;
    } else if (parentLower.includes(term)) {
      total += 50;
      matchedTerms += 1;
      bestTier = Math.min(bestTier, 3);
      onlyAncestor = false;
    } else if (ancestorLower.includes(term)) {
      total += 25;
      matchedTerms += 1;
      bestTier = Math.min(bestTier, 4);
    } else if (bodyMatchesTerm(term)) {
      total += 15;
      matchedTerms += 1;
      bestTier = Math.min(bestTier, 5);
      onlyAncestor = false;
    }
  }
  return {
    score: total,
    matchedTerms,
    hitTier: bestTier,
    isOnlyAncestorHit: matchedTerms > 0 && onlyAncestor
  };
}

// src/core/mocIndex.ts
var MOC_NODE_BUDGET = 500;
function buildMocIndex(snapshot, mocTree) {
  const registeredMocKeys = /* @__PURE__ */ new Set();
  const treeChildrenByKey = /* @__PURE__ */ new Map();
  let indexPageKey;
  if (mocTree) {
    if (mocTree.indexPage) {
      const idxPage = resolvePageSelector(snapshot, mocTree.indexPage);
      if (idxPage) {
        indexPageKey = idxPage.pathKey;
        registeredMocKeys.add(idxPage.pathKey);
      }
    }
    const nodeToPathKey = /* @__PURE__ */ new Map();
    for (const [nodeKey, display] of mocTree.allNodes.entries()) {
      const resolved = resolvePageSelector(snapshot, display);
      if (resolved) {
        nodeToPathKey.set(nodeKey, resolved.pathKey);
        registeredMocKeys.add(resolved.pathKey);
      }
    }
    for (const [parentNodeKey, childNodeKeys] of mocTree.childrenOf.entries()) {
      const parentPathKey = nodeToPathKey.get(parentNodeKey);
      if (!parentPathKey) {
        continue;
      }
      const mappedChildren = [];
      for (const childNodeKey of childNodeKeys) {
        const childPathKey = nodeToPathKey.get(childNodeKey);
        if (childPathKey && childPathKey !== parentPathKey && !mappedChildren.includes(childPathKey)) {
          mappedChildren.push(childPathKey);
        }
      }
      if (mappedChildren.length > 0) {
        treeChildrenByKey.set(parentPathKey, mappedChildren);
      }
    }
  }
  const entriesByMoc = /* @__PURE__ */ new Map();
  const mocsOfPage = /* @__PURE__ */ new Map();
  for (const mocPathKey of registeredMocKeys) {
    const page = snapshot.pagesByKey.get(mocPathKey);
    if (!page) {
      continue;
    }
    const entries = extractMocEntries(page, snapshot, registeredMocKeys, treeChildrenByKey.get(mocPathKey));
    entriesByMoc.set(mocPathKey, entries);
    for (const entry of entries) {
      if (!entry.targetPathKey) {
        continue;
      }
      let list = mocsOfPage.get(entry.targetPathKey);
      if (!list) {
        list = [];
        mocsOfPage.set(entry.targetPathKey, list);
      }
      if (!list.some((item) => item.mocPathKey === mocPathKey)) {
        list.push({
          mocName: page.pageName,
          mocPathKey,
          sectionPath: entry.sectionPath,
          viaTreeMount: entry.viaTreeMount
        });
      }
    }
  }
  return { registeredMocKeys, entriesByMoc, mocsOfPage, indexPageKey };
}
function extractMocEntries(page, snapshot, registeredMocKeys, treeChildKeys) {
  const dedup = /* @__PURE__ */ new Map();
  for (const link of page.signals.wikiLinks) {
    const targetPathKey = snapshot.pageNameMap.get(link.targetKey);
    if (targetPathKey === page.pathKey) {
      continue;
    }
    const dedupKey = targetPathKey ? `p:${targetPathKey}` : `c:${link.targetKey}`;
    const rawAncestors = link.blockIndex >= 0 ? buildBlockAncestorTitles(page.parsed, link.blockIndex, { stripHeading: true }) : [];
    const cleanedAncestors = rawAncestors.map(cleanBreadcrumbText).filter((s) => s.length > 0);
    const sectionPath = cleanedAncestors.join(" \u203A ");
    const parentSection = cleanedAncestors[cleanedAncestors.length - 1] ?? "";
    const parentBlockIndex = link.blockIndex >= 0 ? page.parsed.blocks[link.blockIndex]?.parent ?? -1 : -1;
    const existing = dedup.get(dedupKey);
    if (existing) {
      if (link.note && !existing.notes.includes(link.note)) {
        existing.notes.push(link.note);
      }
      continue;
    }
    const targetPage = targetPathKey ? snapshot.pagesByKey.get(targetPathKey) : void 0;
    dedup.set(dedupKey, {
      targetPathKey,
      conceptKey: targetPathKey ? void 0 : link.targetKey,
      label: targetPage?.pageName ?? snapshot.ghostConcepts.get(link.targetKey) ?? link.targetName,
      mocPathKey: page.pathKey,
      sectionPath,
      parentSection,
      notes: link.note ? [link.note] : [],
      blockIndex: link.blockIndex,
      parentBlockIndex,
      viaTreeMount: false,
      isRegisteredMoc: targetPathKey ? registeredMocKeys.has(targetPathKey) : false
    });
  }
  for (const childPathKey of treeChildKeys ?? []) {
    const dedupKey = `p:${childPathKey}`;
    if (dedup.has(dedupKey)) {
      continue;
    }
    const childPage = snapshot.pagesByKey.get(childPathKey);
    if (!childPage) {
      continue;
    }
    dedup.set(dedupKey, {
      targetPathKey: childPathKey,
      label: childPage.pageName,
      mocPathKey: page.pathKey,
      sectionPath: "",
      parentSection: "",
      notes: [],
      blockIndex: -1,
      parentBlockIndex: -1,
      viaTreeMount: true,
      isRegisteredMoc: registeredMocKeys.has(childPathKey)
    });
  }
  return [...dedup.values()];
}
function traverseMoc(snapshot, mocIndex, startPathKey, maxMocDepth = 3, nodeBudget = MOC_NODE_BUDGET) {
  const clampedDepth = Math.max(1, Math.min(Math.trunc(maxMocDepth), 5));
  const startPage = snapshot.pagesByKey.get(startPathKey);
  if (!startPage) {
    return { items: [], budgetHit: false };
  }
  const merged = /* @__PURE__ */ new Map();
  let visitedNodes = 0;
  let budgetHit = false;
  const getEntries = (pathKey) => {
    const cached = mocIndex.entriesByMoc.get(pathKey);
    if (cached) {
      return cached;
    }
    const page = snapshot.pagesByKey.get(pathKey);
    return page ? extractMocEntries(page, snapshot, mocIndex.registeredMocKeys) : [];
  };
  const dfs = (mocPathKey, depth, ancestorMocs, onStack) => {
    if (budgetHit) {
      return;
    }
    for (const entry of getEntries(mocPathKey)) {
      if (visitedNodes >= nodeBudget) {
        budgetHit = true;
        return;
      }
      visitedNodes += 1;
      const mergeKey = entry.targetPathKey ? `p:${entry.targetPathKey}` : `c:${entry.conceptKey}`;
      const existing = merged.get(mergeKey);
      if (existing) {
        existing.alsoAtCount += 1;
        if (depth < existing.depth) {
          existing.depth = depth;
          existing.entry = entry;
          existing.ancestorMocs = ancestorMocs;
          existing.viaTreeMount = entry.viaTreeMount;
        }
      } else {
        merged.set(mergeKey, {
          entry,
          ancestorMocs,
          depth,
          alsoAtCount: 0,
          viaTreeMount: entry.viaTreeMount
        });
      }
      if (entry.targetPathKey && mocIndex.registeredMocKeys.has(entry.targetPathKey) && depth < clampedDepth && !onStack.has(entry.targetPathKey)) {
        const childPage = snapshot.pagesByKey.get(entry.targetPathKey);
        if (childPage) {
          onStack.add(entry.targetPathKey);
          dfs(entry.targetPathKey, depth + 1, [...ancestorMocs, childPage.pageName], onStack);
          onStack.delete(entry.targetPathKey);
        }
      }
    }
  };
  dfs(startPathKey, 1, [startPage.pageName], /* @__PURE__ */ new Set([startPathKey]));
  return { items: [...merged.values()], budgetHit };
}

// src/core/outlineListTree.ts
var INDEX_PROPERTY_REGEX = /^\s*index::[ \t]*(.*)$/i;
var WIKI_LINK_IN_NODE_REGEX = /\[\[([^[\]]+)\]\]/;
function normalizeOutlineNodeName(raw, stripHashPrefix = false) {
  let value = raw.trim();
  while (value.length >= 2 && (value.startsWith('"') && value.endsWith('"') || value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim();
  }
  if (stripHashPrefix && value.startsWith("#")) {
    value = value.replace(/^#+/, "").trim();
  }
  const wikiMatch = WIKI_LINK_IN_NODE_REGEX.exec(value);
  if (wikiMatch && wikiMatch[1]) {
    let target = wikiMatch[1].trim();
    const pipeIdx = target.indexOf("|");
    if (pipeIdx >= 0) {
      target = target.slice(0, pipeIdx).trim();
    }
    const hashIdx = target.indexOf("#");
    if (hashIdx >= 0) {
      target = target.slice(0, hashIdx).trim();
    }
    return target.trim();
  }
  while (value.startsWith("[[") && value.endsWith("]]") && value.length > 4) {
    value = value.slice(2, -2).trim();
  }
  if (stripHashPrefix && value.startsWith("#")) {
    value = value.replace(/^#+/, "").trim();
  }
  return value.trim();
}
function extractExplicitIndexPage(parsed) {
  for (const line of parsed.pageProperties) {
    const match = INDEX_PROPERTY_REGEX.exec(line);
    if (!match) {
      continue;
    }
    const rawValue = (match[1] ?? "").trim();
    if (!rawValue) {
      continue;
    }
    const normalized = normalizeOutlineNodeName(rawValue, false);
    if (normalized) {
      return normalized;
    }
  }
  return void 0;
}
function pushUnique(map, key, value) {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  if (!list.includes(value)) {
    list.push(value);
  }
}
function parseOutlineListTree(content, options = {}) {
  const stripHashPrefix = options.stripHashPrefix ?? false;
  const inferSingleRootAsIndex = options.inferSingleRootAsIndex ?? false;
  const parsed = parseMarkdown(options.filePath ?? "outline-list.md", content);
  const allNodes = /* @__PURE__ */ new Map();
  const childrenOf = /* @__PURE__ */ new Map();
  const parentsOf = /* @__PURE__ */ new Map();
  const roots = [];
  const rootKeys = /* @__PURE__ */ new Set();
  const caseVariants = [];
  const recordedVariants = /* @__PURE__ */ new Set();
  const ensureNode = (rawName) => {
    const key = rawName.toLowerCase();
    const existing = allNodes.get(key);
    if (existing === void 0) {
      allNodes.set(key, rawName);
      return key;
    }
    if (existing !== rawName) {
      const variantTag = `${key}::${rawName}`;
      if (!recordedVariants.has(variantTag)) {
        recordedVariants.add(variantTag);
        caseVariants.push({ canonical: existing, variant: rawName });
      }
    }
    return key;
  };
  const addRoot = (nodeKey) => {
    if (!rootKeys.has(nodeKey)) {
      rootKeys.add(nodeKey);
      roots.push(allNodes.get(nodeKey) ?? nodeKey);
    }
  };
  const visitBlock = (blockIndex, parentKey) => {
    const block = parsed.blocks[blockIndex];
    if (!block) {
      return;
    }
    const firstLine = block.ownLines[0] ?? "";
    let nextParentKey = parentKey;
    if (isSourceBlockLine(firstLine)) {
      const info = parseSourceBlockLine(firstLine);
      const nodeName = info ? normalizeOutlineNodeName(info.content, stripHashPrefix) : "";
      if (nodeName) {
        const nodeKey = ensureNode(nodeName);
        if (parentKey === void 0) {
          addRoot(nodeKey);
        } else {
          pushUnique(childrenOf, parentKey, nodeKey);
          pushUnique(parentsOf, nodeKey, parentKey);
        }
        nextParentKey = nodeKey;
      }
    }
    for (const childIndex of block.children) {
      visitBlock(childIndex, nextParentKey);
    }
  };
  for (let i = 0; i < parsed.blocks.length; i++) {
    const block = parsed.blocks[i];
    if (block && block.parent === -1) {
      visitBlock(i, void 0);
    }
  }
  const cycles = detectCycles(allNodes, childrenOf);
  const explicitIndexPage = extractExplicitIndexPage(parsed);
  let indexPage = explicitIndexPage;
  if (!indexPage && inferSingleRootAsIndex && roots.length === 1) {
    indexPage = roots[0];
  }
  return {
    roots,
    allNodes,
    childrenOf,
    parentsOf,
    caseVariants,
    cycles,
    explicitIndexPage,
    indexPage
  };
}
function detectCycles(allNodes, childrenOf) {
  const state = /* @__PURE__ */ new Map();
  const stack = [];
  const cycles = [];
  const seenCycleKeys = /* @__PURE__ */ new Set();
  const dfs = (nodeKey) => {
    state.set(nodeKey, 1);
    stack.push(nodeKey);
    for (const childKey of childrenOf.get(nodeKey) ?? []) {
      const childState = state.get(childKey) ?? 0;
      if (childState === 1) {
        const startIdx = stack.indexOf(childKey);
        const cycleKeys = [...stack.slice(startIdx), childKey];
        const signature = canonicalizeCycle(cycleKeys.slice(0, -1));
        if (!seenCycleKeys.has(signature)) {
          seenCycleKeys.add(signature);
          cycles.push({
            path: cycleKeys.map((key) => allNodes.get(key) ?? key)
          });
        }
      } else if (childState === 0) {
        dfs(childKey);
      }
    }
    stack.pop();
    state.set(nodeKey, 2);
  };
  for (const nodeKey of allNodes.keys()) {
    if ((state.get(nodeKey) ?? 0) === 0) {
      dfs(nodeKey);
    }
  }
  return cycles;
}
function canonicalizeCycle(keys) {
  if (keys.length === 0) {
    return "";
  }
  let best = keys.join("->");
  for (let i = 1; i < keys.length; i++) {
    const rotated = [...keys.slice(i), ...keys.slice(0, i)].join("->");
    if (rotated < best) {
      best = rotated;
    }
  }
  return best;
}
function collectDescendants(tree, nodeKey, maxDepth = Number.POSITIVE_INFINITY) {
  const normalized = nodeKey.toLowerCase();
  const result = /* @__PURE__ */ new Set();
  const visited = /* @__PURE__ */ new Set([normalized]);
  const queue = [{ key: normalized, depth: 0 }];
  while (queue.length > 0) {
    const current2 = queue.shift();
    if (current2.depth >= maxDepth) {
      continue;
    }
    for (const childKey of tree.childrenOf.get(current2.key) ?? []) {
      if (visited.has(childKey)) {
        continue;
      }
      visited.add(childKey);
      result.add(childKey);
      queue.push({ key: childKey, depth: current2.depth + 1 });
    }
  }
  return result;
}
function collectAncestors(tree, nodeKey) {
  const normalized = nodeKey.toLowerCase();
  const result = /* @__PURE__ */ new Set();
  const stack = [normalized];
  const visited = /* @__PURE__ */ new Set([normalized]);
  while (stack.length > 0) {
    const current2 = stack.pop();
    for (const parentKey of tree.parentsOf.get(current2) ?? []) {
      if (visited.has(parentKey)) {
        continue;
      }
      visited.add(parentKey);
      result.add(parentKey);
      stack.push(parentKey);
    }
  }
  return result;
}
function renderOutlineListTree(tree, formatNode = (name) => name, indentUnit = 2) {
  const lines = [];
  const renderNode = (key, depth, onStack) => {
    const displayName = tree.allNodes.get(key) ?? key;
    const indent = " ".repeat(depth * indentUnit);
    if (onStack.has(key)) {
      lines.push(`${indent}- ${formatNode(displayName, key)} [\u73AF]`);
      return;
    }
    lines.push(`${indent}- ${formatNode(displayName, key)}`);
    onStack.add(key);
    for (const childKey of tree.childrenOf.get(key) ?? []) {
      renderNode(childKey, depth + 1, onStack);
    }
    onStack.delete(key);
  };
  for (const rootName of tree.roots) {
    renderNode(rootName.toLowerCase(), 0, /* @__PURE__ */ new Set());
  }
  return lines;
}

// src/core/noteSearchScoring.ts
function extractTagPagePreview(page, maxChars = 120) {
  for (const block of page.parsed.blocks) {
    const raw = block.ownLines[0] ?? "";
    const cleaned = cleanBreadcrumbText(raw.replace(/^[ \t]*-[ \t]*/, "").replace(/^#{1,6}[ \t]+/, ""));
    if (cleaned) {
      return cleaned.length > maxChars ? `${cleaned.slice(0, maxChars)}\u2026` : cleaned;
    }
  }
  return void 0;
}
function suggestTags(queryTag, availableTags, limit = 5) {
  const key = toTagKey(queryTag);
  if (!key) {
    return [];
  }
  return availableTags.map((tag) => {
    const tKey = toTagKey(tag);
    let score = 0;
    if (tKey.includes(key) || key.includes(tKey)) {
      score = 50;
    } else {
      for (const ch of key) {
        if (tKey.includes(ch)) {
          score += 1;
        }
      }
    }
    return { tag, score };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score || a.tag.localeCompare(b.tag, "zh-CN")).slice(0, limit).map((item) => item.tag);
}
function splitQueryTerms(query) {
  if (!query) {
    return [];
  }
  const seen = /* @__PURE__ */ new Set();
  const terms = [];
  for (const raw of query.trim().split(/\s+/)) {
    const term = raw.toLowerCase();
    if (term && !seen.has(term)) {
      seen.add(term);
      terms.push(term);
    }
  }
  return terms;
}
function getCleanBodyBlocks(page, hiddenSet) {
  const blocks = [];
  for (const block of page.parsed.blocks) {
    const lines = [];
    for (const line of block.ownLines) {
      const propMatch = /^\s*([A-Za-z0-9_./-]+)::(?:\s|$)/.exec(line);
      if (propMatch && propMatch[1] && hiddenSet.has(normalizePropertyKey(propMatch[1]))) {
        continue;
      }
      const cleaned = cleanBreadcrumbText(line);
      if (cleaned) {
        lines.push(cleaned.toLowerCase());
      }
    }
    if (lines.length > 0) {
      blocks.push(lines.join(" "));
    }
  }
  return blocks;
}
function scorePageQuery(page, terms, includeContent, hiddenSet) {
  const nameLower = page.pageName.toLowerCase();
  const tagsLower = page.signals.tags.join(" ").toLowerCase();
  const matched = /* @__PURE__ */ new Set();
  if (terms.every((t2) => nameLower.includes(t2))) {
    const joined = terms.join(" ");
    const score = nameLower === joined ? 100 : nameLower.startsWith(joined) ? 80 : 60;
    return { score, matchedTerms: [...terms], missingTerms: [], reason: "\u6807\u9898\u547D\u4E2D" };
  }
  if (terms.every((t2) => tagsLower.includes(t2))) {
    return { score: 55, matchedTerms: [...terms], missingTerms: [], reason: "\u6807\u7B7E\u547D\u4E2D" };
  }
  let bestBlockScore = 0;
  let bestReason = "";
  const blocks = includeContent ? getCleanBodyBlocks(page, hiddenSet) : [];
  if (includeContent) {
    for (let i = 0; i < page.parsed.blocks.length; i++) {
      const block = page.parsed.blocks[i];
      const text = blocks[i];
      if (!block || !text) {
        continue;
      }
      if (terms.every((t2) => text.includes(t2))) {
        const isHeading = /^\s*(?:-\s+)?#{1,6}[ \t]+/.test(block.ownLines[0] ?? "");
        const cand = isHeading ? 50 : 35;
        if (cand > bestBlockScore) {
          bestBlockScore = cand;
          bestReason = isHeading ? "\u540C\u6807\u9898\u5757\u547D\u4E2D" : "\u540C\u5757\u5171\u73B0";
        }
      }
    }
  }
  let bestPartialScore = 0;
  for (const term of terms) {
    let termScore = 0;
    if (nameLower === term) {
      termScore = 100;
    } else if (nameLower.includes(term)) {
      termScore = 80;
    } else if (tagsLower.includes(term)) {
      termScore = 55;
    } else if (includeContent) {
      for (let i = 0; i < page.parsed.blocks.length; i++) {
        const block = page.parsed.blocks[i];
        const text = blocks[i];
        if (!block || !text || !text.includes(term)) {
          continue;
        }
        const isHeading = /^\s*(?:-\s+)?#{1,6}[ \t]+/.test(block.ownLines[0] ?? "");
        const cand = isHeading ? 50 : 15;
        if (cand > termScore) {
          termScore = cand;
        }
      }
    }
    if (termScore > 0) {
      matched.add(term);
      if (termScore > bestPartialScore) {
        bestPartialScore = termScore;
      }
    }
  }
  const matchedTerms = [...matched];
  const missingTerms = terms.filter((t2) => !matched.has(t2));
  if (missingTerms.length > 0) {
    return {
      score: matchedTerms.length * 200 + bestPartialScore,
      matchedTerms,
      missingTerms
    };
  }
  if (bestBlockScore > 0) {
    return { score: bestBlockScore, matchedTerms, missingTerms: [], reason: bestReason };
  }
  const hitNameOrTag = terms.some((t2) => nameLower.includes(t2) || tagsLower.includes(t2));
  return {
    score: hitNameOrTag ? 22 : 12,
    matchedTerms,
    missingTerms: [],
    reason: hitNameOrTag ? "\u8DE8\u533A\u7EC4\u5408\u547D\u4E2D" : "\u5206\u6563\u6B63\u6587\u547D\u4E2D"
  };
}
function buildTagMatcher(rawTags, includeChildren, tagTree) {
  const requestedKeys = /* @__PURE__ */ new Set();
  const expandedGroups = [];
  for (const raw of rawTags) {
    const key = toTagKey(raw);
    if (!key) {
      continue;
    }
    requestedKeys.add(key);
    const group = /* @__PURE__ */ new Set([key]);
    if (includeChildren && tagTree) {
      for (const desc of collectDescendants(tagTree, key)) {
        group.add(desc);
      }
    }
    expandedGroups.push(group);
  }
  return { expandedGroups, requestedKeys };
}
function pageMatchesTags(page, expandedGroups, tagMode) {
  if (expandedGroups.length === 0) {
    return true;
  }
  const pageKeys = new Set(page.signals.tags.map(toTagKey));
  if (tagMode === "any") {
    return expandedGroups.some((group) => [...group].some((k) => pageKeys.has(k)));
  }
  return expandedGroups.every((group) => [...group].some((k) => pageKeys.has(k)));
}
function isActiveConceptBridge(bridge, mocIndex) {
  return !bridge.pathKey || !mocIndex.registeredMocKeys.has(bridge.pathKey);
}
function getPageActiveConceptBridge(snapshot, mocIndex, pathKey) {
  const bridgeKey = snapshot.pageToConceptBridgeKey.get(pathKey);
  if (!bridgeKey) {
    return void 0;
  }
  const info = snapshot.conceptBridges.get(bridgeKey);
  if (!info || !isActiveConceptBridge(info, mocIndex)) {
    return void 0;
  }
  return info;
}
function computeRelatedScores(snapshot, mocIndex, source, sourceIsConceptBridge = false) {
  const scores = /* @__PURE__ */ new Map();
  const add = (pathKey, delta, reason) => {
    if (pathKey === source.pathKey) {
      return;
    }
    let entry = scores.get(pathKey);
    if (!entry) {
      entry = { score: 0, reasons: [] };
      scores.set(pathKey, entry);
    }
    entry.score += delta;
    if (!entry.reasons.includes(reason)) {
      entry.reasons.push(reason);
    }
  };
  const outSet = snapshot.outLinks.get(source.pathKey) ?? /* @__PURE__ */ new Set();
  const inSet = snapshot.inLinks.get(source.pathKey) ?? /* @__PURE__ */ new Set();
  for (const target of outSet) {
    const isMutual = inSet.has(target);
    add(
      target,
      isMutual ? sourceIsConceptBridge ? 180 : 120 : 45,
      isMutual ? "\u53CC\u5411\u4E92\u94FE" : "\u51FA\u94FE"
    );
  }
  for (const src of inSet) {
    if (!outSet.has(src)) {
      add(src, sourceIsConceptBridge ? 160 : 45, "\u5165\u94FE");
    }
  }
  for (const target of snapshot.pageRefOut.get(source.pathKey) ?? []) {
    add(target, 90, "\u8DE8\u9875\u5757\u5F15\u7528");
  }
  for (const src of snapshot.pageRefIn.get(source.pathKey) ?? []) {
    add(src, sourceIsConceptBridge ? 140 : 90, "\u88AB\u8DE8\u9875\u5757\u5F15\u7528");
  }
  for (const [sibKey, info] of computeMocSiblingScores(mocIndex, source.pathKey).entries()) {
    add(sibKey, 50 + info.score, info.reason);
  }
  const sourceTagKeys = new Set(source.signals.tags.map(toTagKey));
  if (sourceTagKeys.size > 0) {
    const tagFreq = /* @__PURE__ */ new Map();
    for (const page of snapshot.pagesByKey.values()) {
      if (!page.isValidNote) {
        continue;
      }
      for (const tag of page.signals.tags) {
        const key = toTagKey(tag);
        tagFreq.set(key, (tagFreq.get(key) ?? 0) + 1);
      }
    }
    for (const page of snapshot.pagesByKey.values()) {
      if (!page.isValidNote || page.pathKey === source.pathKey) {
        continue;
      }
      for (const tag of page.signals.tags) {
        const key = toTagKey(tag);
        if (sourceTagKeys.has(key)) {
          const rarity = Math.max(4, Math.round(35 / Math.log2((tagFreq.get(key) ?? 1) + 2)));
          add(page.pathKey, rarity, `\u5171\u4EAB\u6807\u7B7E: ${tag}`);
        }
      }
    }
  }
  const sourceBridges = snapshot.pageConceptBridges.get(source.pathKey);
  if (sourceBridges && sourceBridges.size > 0) {
    for (const bridgeKey of sourceBridges) {
      const bridge = snapshot.conceptBridges.get(bridgeKey);
      const owners = snapshot.conceptBridgeInLinks.get(bridgeKey);
      if (!bridge || !isActiveConceptBridge(bridge, mocIndex) || !owners || owners.size <= 1) {
        continue;
      }
      const rarity = Math.max(4, Math.round(32 / Math.log2(owners.size + 1)));
      for (const ownerKey of owners) {
        if (ownerKey !== source.pathKey) {
          add(ownerKey, rarity, `\u5171\u4EAB\u6982\u5FF5\u6865: [[${bridge.display}]]`);
        }
      }
    }
  }
  return scores;
}

// src/core/noteSearchMoc.ts
function runMocSearch(snapshot, mocIndex, params) {
  const { inMoc, relatedTo, terms, rawTags, maxMocDepth, includeContent, limit, hiddenSet, tagFilter } = params;
  const mocPage = resolvePageSelector(snapshot, inMoc);
  if (!mocPage) {
    return {
      mode: "error",
      errorMessage: `\u76EE\u5F55\u9875 "${inMoc}" \u5728\u5F53\u524D\u56FE\u8C31\u4E2D\u4E0D\u5B58\u5728\u3002`,
      hits: []
    };
  }
  if (terms.length === 0 && rawTags.length === 0 && !relatedTo) {
    return {
      mode: "skeleton",
      mocName: mocPage.pageName,
      skeleton: buildMocSkeleton(snapshot, mocIndex, mocPage.pathKey),
      hits: []
    };
  }
  const traversed = traverseMoc(snapshot, mocIndex, mocPage.pathKey, maxMocDepth);
  if (relatedTo) {
    const relPage = resolvePageSelector(snapshot, relatedTo);
    if (!relPage) {
      return {
        mode: "error",
        errorMessage: `\u53C2\u8003\u7B14\u8BB0 "${relatedTo}" \u5728\u5F53\u524D\u56FE\u8C31\u4E2D\u4E0D\u5B58\u5728\u3002`,
        hits: []
      };
    }
    const relBridge = getPageActiveConceptBridge(snapshot, mocIndex, relPage.pathKey);
    const relScores = computeRelatedScores(snapshot, mocIndex, relPage, Boolean(relBridge));
    const hits2 = [];
    for (const item of traversed.items) {
      const pk = item.entry.targetPathKey;
      if (!pk || pk === relPage.pathKey) {
        continue;
      }
      const targetPage = snapshot.pagesByKey.get(pk);
      const rel = relScores.get(pk);
      if (!targetPage || !targetPage.isValidNote || !rel || !tagFilter(targetPage)) {
        continue;
      }
      const qScore = terms.length > 0 ? scorePageQuery(targetPage, terms, includeContent, hiddenSet) : void 0;
      if (qScore && qScore.missingTerms.length > 0) {
        continue;
      }
      hits2.push({
        path: targetPage.path,
        pathKey: pk,
        pageName: targetPage.pageName,
        score: rel.score + (qScore?.score ?? 0),
        tags: targetPage.signals.tags,
        reasons: rel.reasons,
        viaTreeMount: item.viaTreeMount,
        alsoAtCount: item.alsoAtCount
      });
    }
    hits2.sort((a, b) => b.score - a.score || a.pageName.localeCompare(b.pageName, "zh-CN"));
    return {
      mode: "related",
      mocName: mocPage.pageName,
      targetLabel: relPage.pageName,
      directRelatedCount: hits2.length,
      totalHitCount: hits2.length,
      hits: hits2.slice(0, limit),
      fallbackSkeleton: hits2.length < 3 ? buildMocSkeleton(snapshot, mocIndex, mocPage.pathKey) : void 0,
      budgetHit: traversed.budgetHit,
      conceptBridge: relBridge ? {
        status: relBridge.status,
        refCount: relBridge.refCount,
        bodyCharCount: relBridge.bodyCharCount
      } : void 0
    };
  }
  const hits = [];
  let ancestorOnlyCount = 0;
  const originBodyMatched = terms.length > 0 && scorePageQuery(mocPage, terms, includeContent, hiddenSet).missingTerms.length === 0;
  for (const item of traversed.items) {
    if (item.entry.conceptKey) {
      if (terms.length > 0 && rawTags.length === 0 && terms.every((t2) => item.entry.label.toLowerCase().includes(t2))) {
        const refCount = snapshot.ghostConceptInLinks.get(item.entry.conceptKey)?.size ?? 0;
        hits.push({
          path: "",
          pathKey: `concept:${item.entry.conceptKey}`,
          pageName: `[[${item.entry.label}]]`,
          score: 70,
          tags: [],
          reasons: [`\u6982\u5FF5\u6865\u6881\uFF08\u672A\u5EFA\u9875\uFF0C${refCount} \u7BC7\u5F15\u7528\uFF09`],
          isConceptEntry: true,
          conceptRefCount: refCount
        });
      }
      continue;
    }
    const pk = item.entry.targetPathKey;
    const page = snapshot.pagesByKey.get(pk);
    if (!page || !page.isValidNote || !tagFilter(page)) {
      continue;
    }
    if (terms.length === 0) {
      hits.push({
        path: page.path,
        pathKey: pk,
        pageName: page.pageName,
        score: 100 - item.depth * 5,
        tags: page.signals.tags,
        reasons: item.entry.sectionPath ? [item.entry.sectionPath] : [mocPage.pageName],
        isRegisteredMoc: item.entry.isRegisteredMoc,
        mocEntryCount: mocIndex.entriesByMoc.get(pk)?.length,
        viaTreeMount: item.viaTreeMount,
        alsoAtCount: item.alsoAtCount
      });
      continue;
    }
    const bodyBlocks = includeContent ? getCleanBodyBlocks(page, hiddenSet) : [];
    const scored = scoreMocTraversedItem(item, terms, (term) => bodyBlocks.some((b) => b.includes(term)));
    if (scored.matchedTerms < terms.length) {
      continue;
    }
    if (scored.isOnlyAncestorHit) {
      ancestorOnlyCount += 1;
    }
    const outCount = snapshot.outLinks.get(pk)?.size ?? 0;
    const hitBridge = getPageActiveConceptBridge(snapshot, mocIndex, pk);
    hits.push({
      path: page.path,
      pathKey: pk,
      pageName: page.pageName,
      score: scored.score + (item.entry.isRegisteredMoc ? 20 : 0),
      tags: page.signals.tags,
      reasons: item.entry.sectionPath ? [item.entry.sectionPath] : [mocPage.pageName],
      isRegisteredMoc: item.entry.isRegisteredMoc,
      mocEntryCount: mocIndex.entriesByMoc.get(pk)?.length,
      unregisteredHighOutlinkCount: !item.entry.isRegisteredMoc && outCount >= 15 ? outCount : void 0,
      viaTreeMount: item.viaTreeMount,
      alsoAtCount: item.alsoAtCount,
      conceptBridgeStatus: hitBridge?.status,
      conceptBridgeBodyChars: hitBridge?.bodyCharCount,
      conceptRefCount: hitBridge?.refCount
    });
  }
  hits.sort((a, b) => b.score - a.score || a.pageName.localeCompare(b.pageName, "zh-CN"));
  return {
    mode: "search",
    mocName: mocPage.pageName,
    totalHitCount: hits.length,
    hits: hits.slice(0, limit),
    budgetHit: traversed.budgetHit,
    originBodyMatched,
    ancestorOnlyExtraCount: ancestorOnlyCount > limit ? ancestorOnlyCount - limit : void 0,
    queryTerms: [...terms],
    usedTags: [...rawTags]
  };
}

// src/core/tagLint.ts
function auditTags(notes, tagTree) {
  const hasTree = tagTree !== void 0 && tagTree.allNodes.size > 0;
  const knownKeys = hasTree ? new Set(tagTree.allNodes.keys()) : void 0;
  const usageByKey = /* @__PURE__ */ new Map();
  const missingParentIssues = [];
  for (const note of notes) {
    const noteTagKeys = new Set(note.tags.map(toTagKey));
    for (const rawTag of note.tags) {
      const key = toTagKey(rawTag);
      let bucket = usageByKey.get(key);
      if (!bucket) {
        const canonical = tagTree?.allNodes.get(key) ?? rawTag;
        bucket = { display: canonical, count: 0, variants: /* @__PURE__ */ new Map() };
        usageByKey.set(key, bucket);
      }
      bucket.count += 1;
      bucket.variants.set(rawTag, (bucket.variants.get(rawTag) ?? 0) + 1);
    }
    if (hasTree) {
      for (const rawTag of note.tags) {
        const key = toTagKey(rawTag);
        const parents = tagTree.parentsOf.get(key);
        if (!parents || parents.length === 0) {
          continue;
        }
        const ancestors = collectAncestors(tagTree, key);
        let hasAnyAncestor = false;
        for (const anc of ancestors) {
          if (noteTagKeys.has(anc)) {
            hasAnyAncestor = true;
            break;
          }
        }
        if (!hasAnyAncestor) {
          missingParentIssues.push({
            filePath: note.displayPath,
            childTag: tagTree.allNodes.get(key) ?? rawTag,
            missingParents: parents.map((parentKey) => tagTree.allNodes.get(parentKey) ?? parentKey)
          });
        }
      }
    }
  }
  const unregisteredTags = [];
  const suspectedBadSeparators = [];
  const caseMismatches = [];
  for (const [key, bucket] of usageByKey.entries()) {
    if (hasTree && !tagTree.allNodes.has(key)) {
      unregisteredTags.push({ tag: bucket.display, count: bucket.count });
    }
    if (hasSuspectedBadSeparator(bucket.display, knownKeys)) {
      suspectedBadSeparators.push({ tag: bucket.display, count: bucket.count });
    }
    for (const [variant, count] of bucket.variants.entries()) {
      if (variant !== bucket.display) {
        caseMismatches.push({ canonical: bucket.display, variant, count });
      }
    }
  }
  if (tagTree) {
    for (const item of tagTree.caseVariants) {
      caseMismatches.push({ canonical: item.canonical, variant: item.variant, count: 0 });
    }
  }
  const danglingTreeTags = [];
  if (hasTree) {
    for (const [key, display] of tagTree.allNodes.entries()) {
      if (!usageByKey.has(key)) {
        danglingTreeTags.push(display);
      }
    }
  }
  unregisteredTags.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "zh-CN"));
  suspectedBadSeparators.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "zh-CN"));
  return {
    unregisteredTags,
    missingParentIssues,
    danglingTreeTags,
    treeCycles: tagTree?.cycles ?? [],
    suspectedBadSeparators,
    caseMismatches
  };
}
function auditMocTree(mocTree, resolveExists) {
  if (!mocTree) {
    return { missingMocPages: [], treeCycles: [] };
  }
  let missingIndexPage;
  if (mocTree.explicitIndexPage && !resolveExists(mocTree.explicitIndexPage)) {
    missingIndexPage = mocTree.explicitIndexPage;
  }
  const missingMocPages = [];
  for (const display of mocTree.allNodes.values()) {
    if (!resolveExists(display)) {
      missingMocPages.push(display);
    }
  }
  return {
    missingIndexPage,
    missingMocPages,
    treeCycles: mocTree.cycles
  };
}

// src/core/noteSearch.ts
function listTags(graphName, snapshot, tagTree, mocTree, includeIssues = false) {
  const validPages = [...snapshot.pagesByKey.values()].filter((p) => p.isValidNote);
  const taggedNoteCount = validPages.filter((p) => p.signals.tags.length > 0).length;
  const tagCounts = /* @__PURE__ */ new Map();
  const ensureTag = (raw) => {
    const key = toTagKey(raw);
    let bucket = tagCounts.get(key);
    if (!bucket) {
      const display = tagTree?.allNodes.get(key) ?? raw;
      const target = resolvePageSelector(snapshot, display);
      const pageStatus = !target ? "missing" : target.signals.isPlaceholder ? "placeholder" : "ok";
      bucket = { display, count: 0, pageStatus };
      tagCounts.set(key, bucket);
    }
    return bucket;
  };
  for (const display of tagTree?.allNodes.values() ?? []) {
    ensureTag(display);
  }
  for (const page of validPages) {
    for (const tag of page.signals.tags) {
      ensureTag(tag).count += 1;
    }
  }
  const mocIndex = buildMocIndex(snapshot, mocTree);
  const mocCounts = /* @__PURE__ */ new Map();
  for (const pathKey of mocIndex.registeredMocKeys) {
    const page = snapshot.pagesByKey.get(pathKey);
    if (!page) {
      continue;
    }
    const entries = mocIndex.entriesByMoc.get(pathKey) ?? [];
    const validCount = entries.filter(
      (e) => e.targetPathKey && snapshot.pagesByKey.get(e.targetPathKey)?.isValidNote
    ).length;
    mocCounts.set(pathKey, {
      display: page.pageName,
      validCount,
      isIndex: pathKey === mocIndex.indexPageKey
    });
  }
  return {
    graphName,
    validNoteCount: validPages.length,
    taggedNoteCount,
    hasTagTree: (tagTree?.allNodes.size ?? 0) > 0,
    hasMocTree: (mocTree?.allNodes.size ?? 0) > 0 || Boolean(mocTree?.indexPage),
    tagTree,
    mocTree,
    tagCounts,
    mocCounts,
    tagAudit: includeIssues ? auditTags(
      validPages.map((p) => ({ displayPath: p.pageName, tags: p.signals.tags })),
      tagTree
    ) : void 0,
    mocAudit: includeIssues ? auditMocTree(mocTree, (name) => resolvePageSelector(snapshot, name) !== void 0) : void 0
  };
}
function findNotes(snapshot, input, tagTree, mocTree) {
  const terms = splitQueryTerms(input.query);
  const rawTags = (input.tags ?? []).map((t2) => t2.trim()).filter(Boolean);
  const tagMode = input.tagMode === "any" ? "any" : "all";
  const includeChildren = input.includeChildren === true;
  const includeContent = input.includeContent !== false;
  const limit = Math.max(1, Math.min(Math.trunc(input.limit ?? 20), 50));
  const hiddenSet = buildHiddenPropertySet(input.hideProperties ?? DEFAULT_HIDDEN_PROPERTIES);
  const mocIndex = buildMocIndex(snapshot, mocTree);
  if (terms.length === 0 && rawTags.length === 0 && !input.relatedTo?.trim() && !input.inMoc?.trim()) {
    return { mode: "usage", hits: [] };
  }
  const { expandedGroups, requestedKeys } = buildTagMatcher(rawTags, includeChildren, tagTree);
  const tagFilter = (p) => pageMatchesTags(p, expandedGroups, tagMode);
  if (input.inMoc?.trim()) {
    return runMocSearch(snapshot, mocIndex, {
      inMoc: input.inMoc.trim(),
      relatedTo: input.relatedTo?.trim(),
      terms,
      rawTags,
      maxMocDepth: input.maxMocDepth ?? 3,
      includeContent,
      limit,
      hiddenSet,
      tagFilter
    });
  }
  if (input.relatedTo?.trim()) {
    const target = input.relatedTo.trim();
    const relPage = resolvePageSelector(snapshot, target);
    if (!relPage) {
      const cKey = target.replace(/^\[\[|\]\]$/g, "").replace(/___/g, "/").toLowerCase();
      const refs = snapshot.ghostConceptInLinks.get(cKey);
      if (refs && refs.size > 0) {
        const hits3 = [];
        for (const pk of refs) {
          const page = snapshot.pagesByKey.get(pk);
          if (page && page.isValidNote && tagFilter(page)) {
            hits3.push({
              path: page.path,
              pathKey: pk,
              pageName: page.pageName,
              score: 60,
              tags: page.signals.tags,
              reasons: [`\u5F15\u7528\u6982\u5FF5\u6865 [[${snapshot.ghostConcepts.get(cKey) ?? cKey}]]`]
            });
          }
        }
        return {
          mode: "concept-backlinks",
          targetLabel: snapshot.ghostConcepts.get(cKey) ?? target,
          totalHitCount: hits3.length,
          hits: hits3.slice(0, limit)
        };
      }
      return {
        mode: "error",
        errorMessage: `\u53C2\u8003\u7B14\u8BB0\u6216\u6982\u5FF5\u6865\u6881 "${target}" \u5728\u5F53\u524D\u56FE\u8C31\u4E2D\u4E0D\u5B58\u5728\u3002`,
        hits: []
      };
    }
    const bridgeInfo = getPageActiveConceptBridge(snapshot, mocIndex, relPage.pathKey);
    const relScores = computeRelatedScores(snapshot, mocIndex, relPage, Boolean(bridgeInfo));
    const hits2 = [];
    for (const [pk, rel] of relScores.entries()) {
      const page = snapshot.pagesByKey.get(pk);
      if (!page || !page.isValidNote || !tagFilter(page)) {
        continue;
      }
      const qScore = terms.length > 0 ? scorePageQuery(page, terms, includeContent, hiddenSet) : void 0;
      if (qScore && qScore.missingTerms.length > 0) {
        continue;
      }
      const hitBridge = getPageActiveConceptBridge(snapshot, mocIndex, pk);
      hits2.push({
        path: page.path,
        pathKey: pk,
        pageName: page.pageName,
        score: rel.score + (qScore?.score ?? 0),
        tags: page.signals.tags,
        reasons: rel.reasons,
        conceptBridgeStatus: hitBridge?.status,
        conceptBridgeBodyChars: hitBridge?.bodyCharCount,
        conceptRefCount: hitBridge?.refCount
      });
    }
    hits2.sort((a, b) => b.score - a.score || a.pageName.localeCompare(b.pageName, "zh-CN"));
    return {
      mode: "related",
      targetLabel: relPage.pageName,
      memberships: mocIndex.mocsOfPage.get(relPage.pathKey) ?? [],
      totalHitCount: hits2.length,
      hits: hits2.slice(0, limit),
      isIsolatedNote: relScores.size === 0,
      conceptBridge: bridgeInfo ? {
        status: bridgeInfo.status,
        refCount: bridgeInfo.refCount,
        bodyCharCount: bridgeInfo.bodyCharCount
      } : void 0
    };
  }
  const hits = [];
  const partialHits = [];
  for (const page of snapshot.pagesByKey.values()) {
    if (!page.isValidNote || !tagFilter(page)) {
      continue;
    }
    const isSameName = requestedKeys.size > 0 && requestedKeys.has(page.pageName.toLowerCase());
    if (terms.length === 0) {
      hits.push({
        path: page.path,
        pathKey: page.pathKey,
        pageName: page.pageName,
        score: isSameName ? 1e3 : 50,
        tags: page.signals.tags,
        reasons: isSameName ? ["\u540C\u540D\u4E3B\u9898\u9875"] : ["\u6807\u7B7E\u5339\u914D"],
        isSameNameTopicPage: isSameName,
        topicPreview: isSameName ? extractTagPagePreview(page) : void 0
      });
      continue;
    }
    const scored = scorePageQuery(page, terms, includeContent, hiddenSet);
    const hitBridge = getPageActiveConceptBridge(snapshot, mocIndex, page.pathKey);
    if (scored.missingTerms.length === 0) {
      hits.push({
        path: page.path,
        pathKey: page.pathKey,
        pageName: page.pageName,
        score: scored.score + (isSameName ? 200 : 0),
        tags: page.signals.tags,
        reasons: scored.reason ? [scored.reason] : [],
        isSameNameTopicPage: isSameName,
        topicPreview: isSameName ? extractTagPagePreview(page) : void 0,
        conceptBridgeStatus: hitBridge?.status,
        conceptBridgeBodyChars: hitBridge?.bodyCharCount,
        conceptRefCount: hitBridge?.refCount
      });
    } else if (scored.matchedTerms.length > 0) {
      partialHits.push({
        path: page.path,
        pathKey: page.pathKey,
        pageName: page.pageName,
        score: scored.score,
        tags: page.signals.tags,
        reasons: [`\u90E8\u5206\u547D\u4E2D\uFF08${scored.matchedTerms.length}/${terms.length}\uFF09`],
        missingTerms: scored.missingTerms
      });
    }
  }
  hits.sort((a, b) => b.score - a.score || a.pageName.localeCompare(b.pageName, "zh-CN"));
  partialHits.sort((a, b) => b.score - a.score || a.pageName.localeCompare(b.pageName, "zh-CN"));
  const conceptHints = [];
  if (terms.length > 0) {
    for (const [bridgeKey, info] of snapshot.conceptBridges.entries()) {
      if (!isActiveConceptBridge(info, mocIndex)) {
        continue;
      }
      if (terms.some((t2) => info.display.toLowerCase().includes(t2))) {
        const refKeys = snapshot.conceptBridgeInLinks.get(bridgeKey) ?? /* @__PURE__ */ new Set();
        const samplePages = [...refKeys].map((k) => snapshot.pagesByKey.get(k)?.pageName).filter((n) => Boolean(n)).slice(0, 5);
        conceptHints.push({
          name: info.display,
          refCount: info.refCount,
          samplePages,
          status: info.status,
          bodyCharCount: info.bodyCharCount
        });
      }
    }
    conceptHints.sort((a, b) => b.refCount - a.refCount || a.name.localeCompare(b.name, "zh-CN"));
  }
  let suggested;
  if (hits.length === 0 && rawTags.length > 0) {
    const pool = [
      .../* @__PURE__ */ new Set([
        ...[...snapshot.pagesByKey.values()].flatMap((p) => p.signals.tags),
        ...tagTree ? [...tagTree.allNodes.values()] : []
      ])
    ];
    suggested = [...new Set(rawTags.flatMap((tag) => suggestTags(tag, pool, 3)))].slice(0, 6);
  }
  return {
    mode: "search",
    totalHitCount: hits.length,
    hits: hits.slice(0, limit),
    fallbackPartialHits: hits.length === 0 && partialHits.length > 0 ? partialHits.slice(0, 5) : void 0,
    conceptHints: conceptHints.length > 0 ? conceptHints.slice(0, 5) : void 0,
    suggestedTags: suggested && suggested.length > 0 ? suggested : void 0,
    queryTerms: terms,
    usedTags: rawTags
  };
}

// src/core/noteSearchRender.ts
function finalizeWithinBudget(lines, maxChars, hintText) {
  const full = lines.join("\n").trimEnd();
  if (full.length <= maxChars) {
    return full;
  }
  const footer = `

${hintText ?? t("(output exceeded the {0} character limit and was truncated)", maxChars)}`;
  const bodyBudget = Math.max(0, maxChars - footer.length);
  const kept = [];
  let length = 0;
  for (const line of lines) {
    const nextLen = length + (kept.length > 0 ? 1 : 0) + line.length;
    if (nextLen > bodyBudget) {
      break;
    }
    kept.push(line);
    length = nextLen;
  }
  return `${kept.join("\n").trimEnd()}${footer}`;
}
function renderTagList(result, options = {}) {
  const limit = Math.max(1, Math.min(Math.trunc(options.limit ?? 200), 200));
  const maxChars = options.maxChars ?? 2e4;
  const lines = [];
  if (options.showHeader) {
    lines.push(`## [${result.graphName}]`);
  }
  lines.push(
    t(
      "Valid notes: {0}, tagged: {1}.",
      result.validNoteCount,
      result.taggedNoteCount
    )
  );
  lines.push("");
  lines.push(t("### Tag Outline"));
  if (result.tagCounts.size === 0) {
    lines.push(`- ${t("(no tags found)")}`);
  } else {
    const renderedKeys = /* @__PURE__ */ new Set();
    let count = 0;
    const formatTag = (display, key) => {
      renderedKeys.add(key);
      const bucket = result.tagCounts.get(key);
      const n = bucket?.count ?? 0;
      const status = bucket?.pageStatus === "missing" ? ` [${t("no topic page")}]` : bucket?.pageStatus === "placeholder" ? ` [${t("placeholder page")}]` : "";
      return `${display} (${n})${status}`;
    };
    if (result.hasTagTree && result.tagTree) {
      for (const line of renderOutlineListTree(result.tagTree, formatTag)) {
        if (count >= limit) {
          break;
        }
        lines.push(line);
        count += 1;
      }
    }
    const extras = [...result.tagCounts.entries()].filter(([key]) => !renderedKeys.has(key)).sort((a, b) => b[1].count - a[1].count || a[1].display.localeCompare(b[1].display, "zh-CN"));
    for (const [key, bucket] of extras) {
      if (count >= limit) {
        lines.push(t("... ({0} more tag(s) omitted; increase limit to view all)", extras.length));
        break;
      }
      lines.push(`- ${formatTag(bucket.display, key)}`);
      count += 1;
    }
  }
  lines.push("");
  lines.push(t("### Registered MOC Outline (for `inMoc`)"));
  if (!result.hasMocTree || !result.mocTree) {
    lines.push(`- ${t("(no outline-assistant/moc-tree.md configured; pass any note name to `inMoc` for a single-level view)")}`);
  } else {
    const mocByNameKey = /* @__PURE__ */ new Map();
    for (const info of result.mocCounts.values()) {
      mocByNameKey.set(toTagKey(info.display), info);
    }
    const idxKey = result.mocTree.indexPage ? toTagKey(result.mocTree.indexPage) : void 0;
    if (result.mocTree.indexPage && idxKey && !result.mocTree.roots.includes(idxKey)) {
      const idxInfo = mocByNameKey.get(idxKey);
      lines.push(`- ${result.mocTree.indexPage} (${idxInfo?.validCount ?? 0}) [${t("index")}]`);
    }
    const mocLines = renderOutlineListTree(result.mocTree, (display, key) => {
      const info = mocByNameKey.get(key);
      const suffix = info?.isIndex ? ` [${t("index")}]` : "";
      return `${display} (${info?.validCount ?? 0})${suffix}`;
    });
    lines.push(...mocLines);
  }
  if (options.includeIssues && (result.tagAudit || result.mocAudit)) {
    lines.push("");
    lines.push(t("### Health Check"));
    appendAuditLines(lines, result);
  }
  return finalizeWithinBudget(
    lines,
    maxChars,
    t("(output exceeded the {0} character limit; try lowering `limit` or specifying `graphRoot`)", maxChars)
  );
}
function appendAuditLines(lines, result) {
  const ta = result.tagAudit;
  const ma = result.mocAudit;
  let hasIssue = false;
  if (ta) {
    if (ta.unregisteredTags.length > 0) {
      hasIssue = true;
      lines.push(`- ${t("Unregistered tags ({0}): {1}", ta.unregisteredTags.length, ta.unregisteredTags.map((x) => `${x.tag}(${x.count})`).join(", "))}`);
    } else {
      lines.push(`- ${t("Unregistered tags: 0")}`);
    }
    if (ta.danglingTreeTags.length > 0) {
      hasIssue = true;
      lines.push(`- ${t("Dangling tags in tag-tree.md ({0}): {1}", ta.danglingTreeTags.length, ta.danglingTreeTags.join(", "))}`);
    }
    if (ta.missingParentIssues.length > 0) {
      hasIssue = true;
      const sample = ta.missingParentIssues.slice(0, 15).map((i) => `${i.filePath}: ${i.childTag} \u2190 ${i.missingParents.join("/")}`);
      lines.push(`- ${t("Notes missing parent tags ({0}): {1}", ta.missingParentIssues.length, sample.join("; "))}`);
    }
    if (ta.suspectedBadSeparators.length > 0) {
      hasIssue = true;
      lines.push(`- ${t('Suspected bad separators ({0}): {1} (use full-width comma "\uFF0C" to separate multiple tags; if it is one valid tag, register it in tag-tree.md to exempt it)', ta.suspectedBadSeparators.length, ta.suspectedBadSeparators.map((x) => x.tag).join(", "))}`);
    }
    if (ta.caseMismatches.length > 0) {
      hasIssue = true;
      lines.push(`- ${t("Case mismatches ({0}): {1}", ta.caseMismatches.length, ta.caseMismatches.map((x) => `${x.variant} \u2260 ${x.canonical}`).join(", "))}`);
    }
    if (ta.treeCycles.length > 0) {
      hasIssue = true;
      lines.push(`- ${t("Tag tree cycles: {0}", ta.treeCycles.map((c) => c.path.join(" \u2192 ")).join("; "))}`);
    }
  }
  if (ma) {
    if (ma.missingIndexPage) {
      hasIssue = true;
      lines.push(`- ${t("Missing index:: page in moc-tree.md: {0}", ma.missingIndexPage)}`);
    }
    if (ma.missingMocPages.length > 0) {
      hasIssue = true;
      lines.push(`- ${t("Missing pages in moc-tree.md ({0}): {1}", ma.missingMocPages.length, ma.missingMocPages.join(", "))}`);
    } else {
      lines.push(`- ${t("Missing pages in moc-tree.md: 0")}`);
    }
    if (ma.treeCycles.length > 0) {
      hasIssue = true;
      lines.push(`- ${t("MOC tree cycles: {0}", ma.treeCycles.map((c) => c.path.join(" \u2192 ")).join("; "))}`);
    }
  }
  if (!hasIssue) {
    lines.push(`- ${t("No issues found.")}`);
  }
}
function renderSkeletonLines(sections) {
  if (sections.length === 0) {
    return [`- ${t("(empty MOC)")}`];
  }
  const lines = [];
  for (const section of sections) {
    const conceptText = section.conceptCount > 0 ? `, ${t("{0} concept link(s)", section.conceptCount)}` : "";
    lines.push(`- ${section.title} (${t("{0} note(s)", section.validNoteCount)}${conceptText})`);
    for (const sub of section.subMocs) {
      lines.push(`  - [${t("MOC")}] ${sub.name} (${t("{0} note(s)", sub.validNoteCount)})`);
    }
  }
  return lines;
}
function formatHitLine(hit, index, formatPath) {
  const badges = [];
  if (hit.isSameNameTopicPage) {
    badges.push(`[${t("same-name topic page")}]`);
  }
  if (hit.isRegisteredMoc) {
    badges.push(`[${t('MOC \xB7 {0} entries, pass inMoc: "{1}" for skeleton', hit.mocEntryCount ?? 0, hit.pageName)}]`);
  } else if (hit.unregisteredHighOutlinkCount !== void 0) {
    badges.push(`[${t("unregistered, {0} outlinks", hit.unregisteredHighOutlinkCount)}]`);
  }
  if (hit.conceptBridgeStatus && !hit.isConceptEntry) {
    badges.push(`[${t("concept bridge \xB7 {0} ref(s)", hit.conceptRefCount ?? 0)}]`);
  }
  if (hit.viaTreeMount) {
    badges.push(`[${t("tree mount")}]`);
  }
  if ((hit.alsoAtCount ?? 0) > 0) {
    badges.push(`[${t("also at {0} other place(s)", hit.alsoAtCount ?? 0)}]`);
  }
  const loc = hit.isConceptEntry ? hit.pageName : `${hit.pageName} (${formatPath(hit.path)})`;
  const tagSuffix = hit.tags.length > 0 ? `  tags: ${hit.tags.join("\uFF0C")}` : "";
  const badgeSuffix = badges.length > 0 ? ` ${badges.join(" ")}` : "";
  const out = [`${index + 1}. ${loc}${badgeSuffix}${tagSuffix}`];
  if (hit.reasons.length > 0) {
    out.push(`   ${hit.reasons.join(" \xB7 ")}`);
  }
  if (hit.topicPreview) {
    out.push(`   ${t("Topic first-block preview: {0}", hit.topicPreview)}`);
  }
  if (hit.missingTerms && hit.missingTerms.length > 0) {
    out.push(`   ${t("Missing terms: {0}", hit.missingTerms.join(", "))}`);
  }
  return out;
}
function renderNoteFind(result, options = {}) {
  const maxChars = options.maxChars ?? 2e4;
  const formatPath = options.formatPath ?? ((p) => p.replace(/\\/g, "/"));
  const lines = [];
  if (result.mode === "usage") {
    return [
      t("Please pass at least one filter to #noteFind:"),
      `1. ${t("`inMoc` (optionally with `query` / `tags`) \u2014 browse or search within a registered MOC.")}`,
      `2. ${t("`relatedTo` (note name/path or concept bridge) \u2014 find linked notes, cross-note block refs, siblings, shared tags & concept bridges.")}`,
      `3. ${t('`tags` (strictly front-matter `tags::`, with `tagMode: "all" | "any"` and `includeChildren`).')}`,
      `4. ${t("`query` (space-separated short terms, co-occurrence ranked).")}`
    ].join("\n");
  }
  if (result.mode === "error") {
    return result.errorMessage ?? t("No matching result.");
  }
  if (result.mode === "skeleton") {
    lines.push(t('MOC skeleton for "{0}":', result.mocName ?? ""));
    lines.push("");
    lines.push(...renderSkeletonLines(result.skeleton ?? []));
    lines.push("");
    lines.push(
      t(
        "Note: passing only `inMoc` returns skeleton counts (`maxMocDepth` only controls directory recursion, not a full note list). To list notes inside, add `query`/`tags`, use `relatedTo`, or read the MOC page directly."
      )
    );
    return finalizeWithinBudget(lines, maxChars);
  }
  if (result.mode === "concept-backlinks") {
    const total2 = result.totalHitCount ?? result.hits.length;
    lines.push(
      total2 > result.hits.length ? t('Concept bridge "[[{0}]]" (no page file yet) is referenced by {1} note(s), showing first {2}:', result.targetLabel ?? "", total2, result.hits.length) : t('Concept bridge "[[{0}]]" (no page file yet) is referenced by {1} note(s):', result.targetLabel ?? "", result.hits.length)
    );
    lines.push("");
    result.hits.forEach((hit, idx) => lines.push(...formatHitLine(hit, idx, formatPath)));
    return finalizeWithinBudget(lines, maxChars);
  }
  if (result.mode === "related") {
    const total2 = result.totalHitCount ?? result.directRelatedCount ?? result.hits.length;
    if (result.mocName) {
      lines.push(
        total2 > result.hits.length ? t('Direct relations to "{0}" inside MOC "{1}": {2}, showing first {3}.', result.targetLabel ?? "", result.mocName, total2, result.hits.length) : t('Direct relations to "{0}" inside MOC "{1}": {2}.', result.targetLabel ?? "", result.mocName, result.directRelatedCount ?? result.hits.length)
      );
    } else {
      lines.push(
        total2 > result.hits.length ? t('Notes related to "{0}": {1}, showing first {2} (increase `limit` or add filters to narrow down).', result.targetLabel ?? "", total2, result.hits.length) : t('Notes related to "{0}": {1}.', result.targetLabel ?? "", result.hits.length)
      );
    }
    if (result.conceptBridge) {
      const statusLabel = result.conceptBridge.status === "placeholder" ? t("placeholder page") : t("short note \xB7 {0} chars", result.conceptBridge.bodyCharCount);
      lines.push(
        t(
          "Concept bridge ({0}, referenced by {1} note(s)); direct references are ranked first.",
          statusLabel,
          result.conceptBridge.refCount
        )
      );
    }
    if (result.memberships && result.memberships.length > 0) {
      const nav = result.memberships.map((m) => {
        const tag = m.viaTreeMount ? ` [${t("tree mount")}]` : "";
        return `${m.mocName}${m.sectionPath ? ` \u203A ${m.sectionPath}` : ""}${tag}`;
      });
      lines.push(t("Belongs to MOC: {0}", nav.join(" | ")));
    }
    if (result.isIsolatedNote) {
      lines.push(t("This note appears isolated (no links, block refs, MOC siblings, shared tags, or concept bridges). Try `query` instead."));
    }
    lines.push("");
    result.hits.forEach((hit, idx) => lines.push(...formatHitLine(hit, idx, formatPath)));
    if (result.fallbackSkeleton && result.fallbackSkeleton.length > 0) {
      lines.push("");
      lines.push(t('Fewer than 3 direct relations found. Skeleton of "{0}" is attached below:', result.mocName ?? ""));
      lines.push(...renderSkeletonLines(result.fallbackSkeleton));
    }
    return finalizeWithinBudget(lines, maxChars);
  }
  const scope = result.mocName ? t(' inside MOC "{0}"', result.mocName) : "";
  const total = result.totalHitCount ?? result.hits.length;
  lines.push(
    total > result.hits.length ? t("Found {0} note(s){1}, showing first {2} (increase `limit` or add filters to narrow down).", total, scope, result.hits.length) : t("Found {0} note(s){1}.", result.hits.length, scope)
  );
  if (result.originBodyMatched) {
    lines.push(t('Note: the starting MOC page "{0}" itself also matches the query in its body.', result.mocName ?? ""));
  }
  if (result.budgetHit) {
    lines.push(t("Note: MOC traversal hit the 500-node budget; add more keywords or lower `maxMocDepth`."));
  }
  if (result.conceptHints && result.conceptHints.length > 0) {
    lines.push("");
    lines.push(t("Matching concept bridges:"));
    for (const hint of result.conceptHints) {
      const statusLabel = hint.status === "placeholder" ? t("placeholder page") : hint.status === "short" ? t("short note \xB7 {0} chars", hint.bodyCharCount ?? 0) : t("no page file yet");
      lines.push(`- [[${hint.name}]] (${statusLabel}, ${t("{0} ref(s)", hint.refCount)}): ${hint.samplePages.join(", ")}`);
    }
  }
  lines.push("");
  if (result.hits.length === 0) {
    lines.push(t("No exact matches found."));
    if (result.suggestedTags && result.suggestedTags.length > 0) {
      lines.push(t("Did you mean tag(s): {0}?", result.suggestedTags.join(", ")));
    }
    if (result.fallbackPartialHits && result.fallbackPartialHits.length > 0) {
      lines.push("");
      lines.push(t("Partial matches (consider splitting Chinese terms with spaces):"));
      result.fallbackPartialHits.forEach((hit, idx) => lines.push(...formatHitLine(hit, idx, formatPath)));
    }
  } else {
    result.hits.forEach((hit, idx) => lines.push(...formatHitLine(hit, idx, formatPath)));
    if ((result.ancestorOnlyExtraCount ?? 0) > 0) {
      lines.push("");
      lines.push(t("({0} more note(s) matched only via ancestor MOC name; add keywords to narrow down.)", result.ancestorOnlyExtraCount ?? 0));
    }
  }
  return finalizeWithinBudget(
    lines,
    maxChars,
    t("(output exceeded the {0} character limit; try lowering `limit` or adding filters)", maxChars)
  );
}

// cli-assistant-files.ts
var fs3 = __toESM(require("node:fs"));
var path7 = __toESM(require("node:path"));
function stripUtf8Bom(text) {
  return text.charCodeAt(0) === 65279 ? text.slice(1) : text;
}
function readAssistantOutlineFile(graphRoot, fileName) {
  const filePath = path7.join(graphRoot, ASSISTANT_DIR_NAME, fileName);
  try {
    if (!fs3.statSync(filePath).isFile()) {
      return void 0;
    }
    return stripUtf8Bom(fs3.readFileSync(filePath, "utf8"));
  } catch (error) {
    const code = error?.code;
    if (code !== "ENOENT" && code !== "ENOTDIR") {
      console.error(
        `[bri] \u8BFB\u53D6\u914D\u7F6E\u6587\u4EF6\u5931\u8D25 (${filePath})\uFF0C\u5C06\u6309\u672A\u914D\u7F6E\u964D\u7EA7\uFF1A`,
        error instanceof Error ? error.message : String(error)
      );
    }
    return void 0;
  }
}
function loadAssistantTrees(graphRoot) {
  const tagFilePath = path7.join(graphRoot, ASSISTANT_DIR_NAME, "tag-tree.md");
  const mocFilePath = path7.join(graphRoot, ASSISTANT_DIR_NAME, "moc-tree.md");
  const tagRaw = readAssistantOutlineFile(graphRoot, "tag-tree.md");
  const mocRaw = readAssistantOutlineFile(graphRoot, "moc-tree.md");
  return {
    tagTree: tagRaw !== void 0 ? parseOutlineListTree(tagRaw, {
      stripHashPrefix: true,
      filePath: tagFilePath
    }) : void 0,
    mocTree: mocRaw !== void 0 ? parseOutlineListTree(mocRaw, {
      stripHashPrefix: false,
      filePath: mocFilePath,
      inferSingleRootAsIndex: true
    }) : void 0
  };
}

// cli-router.ts
var fs4 = __toESM(require("node:fs"));
var path8 = __toESM(require("node:path"));
function isRegularFile(target) {
  try {
    return fs4.statSync(target).isFile();
  } catch {
    return false;
  }
}
function resolveScopedContexts(contexts, graphSelector) {
  if (!graphSelector || cleanRawPath(graphSelector).length === 0) {
    return [...contexts];
  }
  const cleaned = cleanRawPath(graphSelector);
  const selectorKey = canonicalRootKey(cleaned);
  const selectorNorm = normalizeGraphKey(cleaned);
  const exact = contexts.filter(
    (ctx) => ctx.canonicalKey === selectorKey || normalizeGraphKey(ctx.root) === selectorNorm
  );
  if (exact.length === 1) return exact;
  const lower = cleaned.toLowerCase();
  const byName = contexts.filter(
    (ctx) => ctx.displayName.toLowerCase() === lower || path8.basename(ctx.root).toLowerCase() === lower || path8.basename(ctx.canonicalPath).toLowerCase() === lower
  );
  if (byName.length === 1) return byName;
  if (byName.length > 1) {
    const list = byName.map((c) => `  - ${c.root}\uFF08\u5C55\u793A\u540D\uFF1A${c.displayName}\uFF09`).join("\n");
    throw new Error(
      `--graph "${cleaned}" \u5B58\u5728\u6B67\u4E49\uFF0C\u5339\u914D\u5230\u4EE5\u4E0B\u591A\u4E2A\u56FE\u8C31\uFF0C\u8BF7\u6539\u7528\u5B8C\u6574\u8DEF\u5F84\u6216\u6D88\u6B67\u540D\uFF1A
${list}`
    );
  }
  const loadedList = contexts.map((c) => `  - ${c.root}\uFF08${c.displayName}\uFF09`).join("\n");
  throw new Error(`--graph "${cleaned}" \u672A\u52A0\u8F7D\u3002\u5F53\u524D\u5DF2\u7D22\u5F15\u7684\u56FE\u8C31\uFF1A
${loadedList}`);
}
function actualNoteDirsOf(ctx) {
  const dirs = /* @__PURE__ */ new Set();
  try {
    for (const e of fs4.readdirSync(ctx.root, { withFileTypes: true })) {
      if (e.isDirectory() && !e.name.startsWith(".") && NOTE_DIR_NAMES.includes(e.name.toLowerCase())) {
        dirs.add(e.name);
      }
    }
  } catch {
  }
  for (const rel of Object.keys(ctx.index.files)) {
    const slash = rel.indexOf("/");
    if (slash > 0) {
      const head = rel.slice(0, slash);
      if (NOTE_DIR_NAMES.includes(head.toLowerCase())) dirs.add(head);
    }
  }
  return dirs.size > 0 ? [...dirs] : [...NOTE_DIR_NAMES];
}
function resolveCliFile(allContexts, rawFilePath, graphSelector, opts) {
  const cleaned = cleanRawPath(rawFilePath);
  if (!cleaned) throw new Error("\u7F3A\u5C11\u6587\u4EF6\u8DEF\u5F84\u53C2\u6570\u3002");
  const scoped = resolveScopedContexts(allContexts, graphSelector);
  const isMulti = allContexts.length > 1;
  const canonicalRoots = scoped.map((c) => c.canonicalPath);
  const byCanonicalKey = new Map(scoped.map((c) => [c.canonicalKey, c]));
  const isAbs = path8.isAbsolute(cleaned);
  const routeInput = isAbs ? resolveCanonicalPath(cleaned) : cleaned;
  const routed = routeGraphFile({
    rawFilePath: routeInput,
    requestedGraphRoot: graphSelector ? scoped[0]?.canonicalPath : void 0,
    roots: canonicalRoots,
    exists: isRegularFile
  });
  let chosenCtx;
  let chosenAbs;
  if (routed.kind === "ok") {
    if (!routed.graphRoot) {
      const loadedList = allContexts.map((c) => `  - ${c.root}`).join("\n");
      throw new Error(
        `\u6587\u4EF6\u300C${cleaned}\u300D\u4E0D\u5728\u4EFB\u4F55\u5DF2\u52A0\u8F7D\u7684\u56FE\u8C31\u6839\u76EE\u5F55\u5185\uFF0C\u8BF7\u901A\u8FC7 --root \u52A0\u8F7D\u5BF9\u5E94\u56FE\u8C31\u3002
\u5F53\u524D\u5DF2\u7D22\u5F15\u7684\u56FE\u8C31\uFF1A
${loadedList}`
      );
    }
    chosenCtx = byCanonicalKey.get(normalizeGraphKey(routed.graphRoot));
    chosenAbs = routed.absolutePath;
  } else if (routed.kind === "ambiguous") {
    throw new Error(routed.message);
  } else if (!isAbs) {
    const normalizedRel = path8.normalize(cleaned);
    if (normalizedRel.startsWith("..") || path8.isAbsolute(normalizedRel)) {
      throw new Error(routed.message);
    }
    const posixRel = normalizedRel.replace(/\\/g, "/").replace(/^\.\//, "");
    const candidates = /* @__PURE__ */ new Map();
    const addCandidate = (ctx, rel2) => {
      const candidateAbs = path8.resolve(ctx.canonicalPath, rel2);
      if (!isPathWithinRoot(candidateAbs, ctx.canonicalPath)) return;
      if (!isRegularFile(candidateAbs)) return;
      const finalRel = path8.relative(ctx.canonicalPath, candidateAbs).replace(/\\/g, "/");
      const key = `${ctx.canonicalKey}\0${normalizeGraphKey(finalRel)}`;
      if (!candidates.has(key)) {
        candidates.set(key, { ctx, absPath: candidateAbs, rel: finalRel });
      }
    };
    for (const ctx of scoped) {
      for (const dir of actualNoteDirsOf(ctx)) {
        addCandidate(ctx, `${dir}/${posixRel}`);
      }
      for (const indexedRel of Object.keys(ctx.index.files)) {
        if (indexedRel === posixRel || indexedRel.endsWith(`/${posixRel}`)) {
          addCandidate(ctx, indexedRel);
        }
      }
    }
    const list = [...candidates.values()];
    if (list.length === 1) {
      chosenCtx = list[0].ctx;
      chosenAbs = list[0].absPath;
    } else if (list.length > 1) {
      const detail = list.map((item) => `  - [${item.ctx.displayName}] ${item.rel} (${item.absPath})`).join("\n");
      throw new Error(
        `\u8DEF\u5F84\u300C${cleaned}\u300D\u547D\u4E2D\u4E86\u591A\u4E2A\u5019\u9009\u6587\u4EF6\uFF0C\u8BF7\u4F20\u5165\u5B8C\u6574\u76F8\u5BF9\u8DEF\u5F84\u6216\u7528 --graph \u6D88\u6B67\uFF1A
${detail}`
      );
    } else {
      throw new Error(routed.message);
    }
  } else {
    throw new Error(routed.message);
  }
  if (!chosenCtx || !chosenAbs) {
    throw new Error(routed.kind === "not-found" ? routed.message : `\u672A\u627E\u5230\u6587\u4EF6: ${cleaned}`);
  }
  const rel = path8.relative(chosenCtx.canonicalPath, chosenAbs).replace(/\\/g, "/");
  if (!ownHas(chosenCtx.index.files, rel)) {
    refreshGraphContext(chosenCtx, { ...opts, fresh: true });
    if (!ownHas(chosenCtx.index.files, rel)) {
      throw new Error(
        `\u6587\u4EF6\u300C${rel}\u300D\u5B58\u5728\uFF0C\u4F46\u4E0D\u5728\u56FE\u8C31 [${chosenCtx.displayName}] \u7684\u7D22\u5F15\u8303\u56F4\u5185\uFF08\u8BF7\u786E\u8BA4\u5B83\u4F4D\u4E8E pages/ \u6216 journals/ \u4E0B\uFF0C\u4E14\u672A\u88AB\u6392\u9664\u89C4\u5219\u8DF3\u8FC7\uFF09\u3002`
      );
    }
  }
  return {
    ctx: chosenCtx,
    rel,
    absPath: chosenAbs,
    displayPath: isMulti ? `[${chosenCtx.displayName}] ${rel}` : rel
  };
}
function findUuidInOtherGraphs(allContexts, excludeKeys, uuid) {
  const found = [];
  for (const ctx of allContexts) {
    if (excludeKeys.has(ctx.canonicalKey)) continue;
    const hits = ownGet(ctx.index.ids, uuid);
    if (hits && hits.length > 0) found.push(ctx.displayName);
  }
  return found;
}
function formatCrossGraphHints(allContexts, ownerCtx, uuids) {
  if (allContexts.length <= 1) return [];
  const exclude = /* @__PURE__ */ new Set([ownerCtx.canonicalKey]);
  const seen = /* @__PURE__ */ new Set();
  const hints = [];
  for (const raw of uuids) {
    const uuid = raw.toLowerCase();
    if (seen.has(uuid)) continue;
    seen.add(uuid);
    const others = findUuidInOtherGraphs(allContexts, exclude, uuid);
    if (others.length > 0) {
      hints.push(
        `\u63D0\u793A\uFF1AUUID \`${uuid}\` \u4E0D\u5728\u5F53\u524D\u56FE\u8C31 [${ownerCtx.displayName}]\uFF0C\u4F46\u5B58\u5728\u4E8E\u5176\u4ED6\u5DF2\u52A0\u8F7D\u56FE\u8C31\uFF08${others.join("\u3001")}\uFF09\u3002Tine / Logseq \u4E0D\u4F1A\u8DE8\u56FE\u8C31\u6E32\u67D3\u5F15\u7528\u3002`
      );
    }
  }
  return hints;
}

// cli-note-commands.ts
var DEFAULT_MAX_CHARS = 2e4;
function createNoteGraphTargets(roots) {
  const canonicalEntries = roots.map((root) => {
    const canonicalPath = resolveCanonicalPath(root);
    return { root, canonicalPath, canonicalKey: normalizeGraphKey(canonicalPath) };
  });
  const nameMap = buildGraphDisplayNameMap(roots);
  return canonicalEntries.map((entry) => {
    const excludeRoots = canonicalEntries.filter(
      (other) => other.canonicalKey !== entry.canonicalKey && isPathWithinRoot(other.canonicalPath, entry.canonicalPath)
    ).map((other) => other.canonicalPath);
    return {
      root: entry.root,
      canonicalPath: entry.canonicalPath,
      canonicalKey: entry.canonicalKey,
      displayName: nameMap.get(normalizeGraphKey(entry.root)) ?? path9.basename(entry.root),
      excludeRoots
    };
  });
}
async function loadFullForNoteSnapshot(target) {
  const startMs = Date.now();
  const entries = walkMarkdown(target.canonicalPath, { excludeRoots: target.excludeRoots });
  const graph = new GraphIndex({ tabSize: 4 });
  const contents = /* @__PURE__ */ new Map();
  const absPaths = [];
  for (const entry of entries) {
    const abs = path9.join(target.canonicalPath, entry.rel);
    absPaths.push(abs);
    try {
      contents.set(abs, fs5.readFileSync(abs, "utf8"));
    } catch {
    }
  }
  await graph.rebuild(absPaths, (abs) => Promise.resolve(contents.get(abs) ?? ""));
  return { graph, fileCount: absPaths.length, elapsedMs: Date.now() - startMs };
}
async function loadNoteContext(target, verbose) {
  const { tagTree, mocTree } = loadAssistantTrees(target.canonicalPath);
  const { graph, fileCount, elapsedMs } = await loadFullForNoteSnapshot(target);
  if (verbose) {
    console.error(`[${target.displayName}] \u5DF2\u76F4\u8BFB\u5168\u5E93\u5FEB\u7167\uFF08${fileCount} \u7BC7\u7B14\u8BB0\uFF0C${elapsedMs}ms\uFF09`);
  }
  const snapshot = buildGraphLinkSnapshot(target.canonicalPath, graph);
  return { target, snapshot, tagTree, mocTree };
}
function formatSnapshotPath(target, absPath, isMulti) {
  const rel = path9.relative(target.canonicalPath, absPath).replace(/\\/g, "/");
  return isMulti ? `[${target.displayName}] ${rel}` : rel;
}
function truncateOutput(text, maxChars) {
  if (text.length <= maxChars) return text;
  const footer = `

${t("(output exceeded the {0} character limit and was truncated)", maxChars)}`;
  const budget = Math.max(0, maxChars - footer.length);
  const lines = text.split("\n");
  const kept = [];
  let length = 0;
  for (const line of lines) {
    const nextLen = length + (kept.length > 0 ? 1 : 0) + line.length;
    if (nextLen > budget) break;
    kept.push(line);
    length = nextLen;
  }
  return `${kept.join("\n").trimEnd()}${footer}`;
}
function splitTagsValues(rawTags) {
  if (rawTags.length === 0) return [];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const chunk of rawTags) {
    for (const part of chunk.split(/[,，;]/)) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        out.push(trimmed);
      }
    }
  }
  if (out.length === 0) {
    throw new Error("\u53C2\u6570 --tags \u4E0D\u80FD\u4E3A\u7A7A\uFF08\u591A\u6807\u7B7E\u8BF7\u7528\u9017\u53F7\u5206\u9694\u6216\u91CD\u590D\u4F20\u5165 --tags\uFF1B\u4E0D\u4F1A\u6309\u987F\u53F7\u300C\u3001\u300D\u62C6\u5206\uFF09\u3002");
  }
  return out;
}
function normalizeSelectorPath(raw, flagName, scoped, allTargets) {
  if (raw === void 0) return void 0;
  const cleaned = cleanRawPath(raw);
  if (!cleaned) {
    throw new Error(`\u53C2\u6570 ${flagName} \u7F3A\u5C11\u503C`);
  }
  if (!path9.isAbsolute(cleaned)) {
    return cleaned;
  }
  const canonical = resolveCanonicalPath(cleaned);
  const insideScoped = scoped.some((target) => isPathWithinRoot(canonical, target.canonicalPath));
  if (!insideScoped) {
    const loadedList = allTargets.map((item) => `  - ${item.root}\uFF08${item.displayName}\uFF09`).join("\n");
    throw new Error(
      `\u53C2\u6570 ${flagName} \u7684\u8DEF\u5F84\u300C${cleaned}\u300D\u4E0D\u5728\u5F53\u524D\u76EE\u6807\u56FE\u8C31\u8303\u56F4\u5185\uFF0C\u8BF7\u68C0\u67E5 --root \u6216 --graph\u3002
\u5F53\u524D\u5DF2\u52A0\u8F7D\u7684\u56FE\u8C31\uFF1A
${loadedList}`
    );
  }
  return canonical;
}
function resolveCliNoteSelector(snapshot, selector) {
  const direct = resolvePageSelector(snapshot, selector);
  if (direct) return direct;
  const trimmed = selector.trim().replace(/^["']+|["']+$/g, "");
  const lower = trimmed.toLowerCase();
  if (!lower.endsWith(".md") || trimmed.includes("/") || trimmed.includes("\\")) {
    return void 0;
  }
  const stem = trimmed.slice(0, -3);
  const candidates = /* @__PURE__ */ new Map();
  const tryAdd = (candidate) => {
    const hit = resolvePageSelector(snapshot, candidate);
    if (hit) candidates.set(hit.pathKey, hit);
  };
  for (const dir of NOTE_DIR_NAMES) {
    tryAdd(`${dir}/${trimmed}`);
  }
  tryAdd(stem);
  if (candidates.size === 1) {
    return [...candidates.values()][0];
  }
  if (candidates.size > 1) {
    const detail = [...candidates.values()].map((p) => `  - ${path9.relative(snapshot.graphRoot, p.path).replace(/\\/g, "/")}`).join("\n");
    throw new Error(`\u300C${selector}\u300D\u5728\u5F53\u524D\u56FE\u8C31\u5185\u5339\u914D\u5230\u591A\u4E2A\u6587\u4EF6\uFF0C\u8BF7\u6539\u7528\u5B8C\u6574\u76F8\u5BF9\u8DEF\u5F84\uFF1A
${detail}`);
  }
  return void 0;
}
function formatAmbiguousError(selector, matches) {
  const list = matches.map((m) => `  - ${m.target.root}\uFF08${m.target.displayName}\uFF09`).join("\n");
  return t(
    '"{0}" matches notes in multiple graphs. Please pass `graphRoot` to disambiguate:\n{1}',
    selector,
    list
  );
}
function routeScopedTarget(contexts, relatedTo, inMoc) {
  if (relatedTo) {
    const relMatches = [];
    for (const item of contexts) {
      const page = resolveCliNoteSelector(item.snapshot, relatedTo);
      if (page) relMatches.push({ context: item, page });
    }
    if (relMatches.length > 1) {
      return {
        error: formatAmbiguousError(
          relatedTo,
          relMatches.map((m) => m.context)
        )
      };
    }
    if (relMatches.length === 1) {
      const { context: targetCtx, page: relPage } = relMatches[0];
      let resolvedInMoc;
      if (inMoc) {
        const mocInSame = resolveCliNoteSelector(targetCtx.snapshot, inMoc);
        if (mocInSame) {
          resolvedInMoc = mocInSame.path;
        } else {
          const mocInOther = contexts.filter(
            (item) => item !== targetCtx && resolveCliNoteSelector(item.snapshot, inMoc) !== void 0
          );
          if (mocInOther.length > 0) {
            return {
              error: t(
                'Refused cross-graph query: relatedTo "{0}" belongs to graph "{1}", while inMoc "{2}" is in another graph ({3}).',
                relatedTo,
                targetCtx.target.root,
                inMoc,
                mocInOther.map((c) => c.target.root).join(", ")
              )
            };
          }
          resolvedInMoc = inMoc;
        }
      }
      return {
        kind: "single",
        context: targetCtx,
        resolvedRelatedTo: relPage.path,
        resolvedInMoc
      };
    }
    if (!inMoc) {
      const cKey = relatedTo.replace(/^\[\[|\]\]$/g, "").replace(/___/g, "/").toLowerCase();
      const conceptMatches = contexts.filter((item) => item.snapshot.ghostConceptInLinks.has(cKey));
      if (conceptMatches.length === 1) {
        return { kind: "single", context: conceptMatches[0], resolvedRelatedTo: relatedTo };
      }
      if (conceptMatches.length > 1) {
        return { kind: "concept-multi", contexts: conceptMatches };
      }
    }
    return {
      error: t('Note or concept bridge "{0}" was not found in any scoped graph.', relatedTo)
    };
  }
  const mocMatches = [];
  for (const item of contexts) {
    const page = resolveCliNoteSelector(item.snapshot, inMoc);
    if (page) mocMatches.push({ context: item, page });
  }
  if (mocMatches.length > 1) {
    return {
      error: formatAmbiguousError(
        inMoc,
        mocMatches.map((m) => m.context)
      )
    };
  }
  if (mocMatches.length === 1) {
    return {
      kind: "single",
      context: mocMatches[0].context,
      resolvedInMoc: mocMatches[0].page.path
    };
  }
  return { error: t('MOC page "{0}" was not found in any scoped graph.', inMoc) };
}
function parseTagMode(raw) {
  if (raw === void 0) return "all";
  const lowered = raw.trim().toLowerCase();
  if (lowered === "all" || lowered === "any") return lowered;
  throw new Error(`\u53C2\u6570 --tag-mode \u4EC5\u652F\u6301 all \u6216 any\uFF0C\u6536\u5230\uFF1A${raw}`);
}
async function cmdTagList(args, targets) {
  if (args.positional.length > 0) {
    throw new Error(
      `tagList \u4E0D\u63A5\u53D7\u4F4D\u7F6E\u53C2\u6570\uFF08\u6536\u5230\u300C${args.positional.join(" ")}\u300D\uFF09\uFF1B\u6309\u6807\u7B7E\u67E5\u7B14\u8BB0\u8BF7\u6539\u7528 bri noteFind --tags "${args.positional[0]}"`
    );
  }
  const scoped = resolveScopedContexts(targets, str(args.opts.graph));
  if (scoped.length === 0) {
    console.log(t("No Tine graph is currently indexed."));
    return;
  }
  const includeIssues = args.opts.issues === true || args.opts["include-issues"] === true;
  const limit = parseLimit(args.opts.limit, 200, 200);
  const maxChars = parsePositiveInt(args.opts.max, "--max", DEFAULT_MAX_CHARS);
  const perGraphChars = Math.max(1e3, Math.floor(maxChars / scoped.length));
  const isMulti = scoped.length > 1;
  const verbose = args.opts.verbose === true;
  const sections = [];
  for (const target of scoped) {
    const ctx = await loadNoteContext(target, verbose);
    const data = listTags(target.displayName, ctx.snapshot, ctx.tagTree, ctx.mocTree, includeIssues);
    sections.push(
      renderTagList(data, {
        limit,
        includeIssues,
        showHeader: isMulti,
        maxChars: perGraphChars
      })
    );
  }
  console.log(truncateOutput(sections.join("\n\n"), maxChars));
}
async function cmdNoteFind(args, targets) {
  const { opts, positional } = args;
  const explicitQuery = str(opts.query);
  if (explicitQuery !== void 0 && positional.length > 0) {
    throw new Error(
      `\u4E0D\u80FD\u540C\u65F6\u4F20 --query \u4E0E\u4F4D\u7F6E\u53C2\u6570\uFF08\u6536\u5230\u4F4D\u7F6E\u53C2\u6570\u300C${positional.join(" ")}\u300D\uFF09\uFF1B\u8BF7\u7EDF\u4E00\u653E\u8FDB --query\u3002`
    );
  }
  const rawQuery = explicitQuery !== void 0 ? explicitQuery : positional.join(" ");
  const query = rawQuery.trim() || void 0;
  const rawTags = args.tags ?? (str(opts.tags) !== void 0 ? [str(opts.tags)] : []);
  const tags = splitTagsValues(rawTags);
  const tagMode = parseTagMode(str(opts["tag-mode"]));
  const includeChildren = opts["include-children"] === true;
  const hasNoContent = opts["no-content"] === true;
  const explicitIncludeContent = typeof opts["include-content"] === "boolean" ? opts["include-content"] : void 0;
  if (hasNoContent && explicitIncludeContent === true) {
    throw new Error("\u53C2\u6570 --no-content \u4E0E --include-content=true \u51B2\u7A81\uFF0C\u8BF7\u53EA\u4FDD\u7559\u4E00\u4E2A\u3002");
  }
  const includeContent = hasNoContent ? false : explicitIncludeContent !== void 0 ? explicitIncludeContent : true;
  const depthA = str(opts["moc-depth"]);
  const depthB = str(opts["max-moc-depth"]);
  const mocDepthA = depthA !== void 0 ? parseLimit(depthA, 3, 5) : void 0;
  const mocDepthB = depthB !== void 0 ? parseLimit(depthB, 3, 5) : void 0;
  if (mocDepthA !== void 0 && mocDepthB !== void 0 && mocDepthA !== mocDepthB) {
    throw new Error(
      `\u53C2\u6570 --moc-depth\uFF08${mocDepthA}\uFF09\u4E0E --max-moc-depth\uFF08${mocDepthB}\uFF09\u53D6\u503C\u51B2\u7A81\uFF0C\u8BF7\u53EA\u4FDD\u7559\u4E00\u4E2A\u3002`
    );
  }
  const maxMocDepth = mocDepthA ?? mocDepthB ?? 3;
  const limit = parseLimit(opts.limit, 20, 50);
  const maxChars = parsePositiveInt(opts.max, "--max", DEFAULT_MAX_CHARS);
  const hasRelatedFlag = str(opts["related-to"]) !== void 0;
  const hasMocFlag = str(opts["in-moc"]) !== void 0;
  if (hasRelatedFlag && !cleanRawPath(str(opts["related-to"]))) {
    throw new Error("\u53C2\u6570 --related-to \u7F3A\u5C11\u503C");
  }
  if (hasMocFlag && !cleanRawPath(str(opts["in-moc"]))) {
    throw new Error("\u53C2\u6570 --in-moc \u7F3A\u5C11\u503C");
  }
  if (!query && tags.length === 0 && !hasRelatedFlag && !hasMocFlag) {
    console.log(renderNoteFind({ mode: "usage", hits: [] }));
    return;
  }
  const scoped = resolveScopedContexts(targets, str(opts.graph));
  if (scoped.length === 0) {
    console.log(t("No Tine graph is currently indexed."));
    return;
  }
  const relatedTo = normalizeSelectorPath(str(opts["related-to"]), "--related-to", scoped, targets);
  const inMoc = normalizeSelectorPath(str(opts["in-moc"]), "--in-moc", scoped, targets);
  const verbose = opts.verbose === true;
  const contexts = [];
  for (const target of scoped) {
    contexts.push(await loadNoteContext(target, verbose));
  }
  const baseQuery = {
    query,
    tags,
    tagMode,
    includeChildren,
    maxMocDepth,
    includeContent,
    limit
  };
  const isMulti = scoped.length > 1;
  if (relatedTo || inMoc) {
    const routed = routeScopedTarget(contexts, relatedTo, inMoc);
    if ("error" in routed) {
      throw new Error(routed.error);
    }
    if (routed.kind === "concept-multi") {
      const perGraphChars = Math.max(1e3, Math.floor(maxChars / routed.contexts.length));
      const parts = [];
      for (const item2 of routed.contexts) {
        const res = findNotes(
          item2.snapshot,
          { ...baseQuery, relatedTo },
          item2.tagTree,
          item2.mocTree
        );
        parts.push(
          `## [${item2.target.displayName}]
${renderNoteFind(res, {
            maxChars: perGraphChars,
            formatPath: (p) => formatSnapshotPath(item2.target, p, true)
          })}`
        );
      }
      console.log(truncateOutput(parts.join("\n\n"), maxChars));
      return;
    }
    const item = routed.context;
    const result = findNotes(
      item.snapshot,
      {
        ...baseQuery,
        relatedTo: routed.resolvedRelatedTo,
        inMoc: routed.resolvedInMoc
      },
      item.tagTree,
      item.mocTree
    );
    const rendered2 = renderNoteFind(result, {
      maxChars,
      formatPath: (p) => formatSnapshotPath(item.target, p, isMulti)
    });
    console.log(truncateOutput(rendered2, maxChars));
    return;
  }
  if (contexts.length === 1) {
    const item = contexts[0];
    const result = findNotes(item.snapshot, baseQuery, item.tagTree, item.mocTree);
    const rendered2 = renderNoteFind(result, {
      maxChars,
      formatPath: (p) => formatSnapshotPath(item.target, p, false)
    });
    console.log(truncateOutput(rendered2, maxChars));
    return;
  }
  const mergedHits = [];
  const mergedPartial = [];
  const conceptHints = [];
  const suggestedTags = /* @__PURE__ */ new Set();
  let totalHitCount = 0;
  for (const item of contexts) {
    const res = findNotes(item.snapshot, { ...baseQuery, limit: 50 }, item.tagTree, item.mocTree);
    totalHitCount += res.totalHitCount ?? res.hits.length;
    for (const hit of res.hits) {
      mergedHits.push({ hit, target: item.target });
    }
    for (const pHit of res.fallbackPartialHits ?? []) {
      mergedPartial.push({ hit: pHit, target: item.target });
    }
    conceptHints.push(...res.conceptHints ?? []);
    for (const st of res.suggestedTags ?? []) {
      suggestedTags.add(st);
    }
  }
  mergedHits.sort(
    (a, b) => b.hit.score - a.hit.score || a.hit.pageName.localeCompare(b.hit.pageName, "zh-CN")
  );
  mergedPartial.sort(
    (a, b) => b.hit.score - a.hit.score || a.hit.pageName.localeCompare(b.hit.pageName, "zh-CN")
  );
  const pathOwner = /* @__PURE__ */ new Map();
  for (const entry of [...mergedHits, ...mergedPartial]) {
    if (entry.hit.path) {
      pathOwner.set(entry.hit.path, entry.target);
    }
  }
  const combined = {
    mode: "search",
    totalHitCount,
    hits: mergedHits.slice(0, limit).map((x) => x.hit),
    fallbackPartialHits: mergedHits.length === 0 && mergedPartial.length > 0 ? mergedPartial.slice(0, 5).map((x) => x.hit) : void 0,
    conceptHints: conceptHints.length > 0 ? conceptHints.sort((a, b) => b.refCount - a.refCount).slice(0, 5) : void 0,
    suggestedTags: suggestedTags.size > 0 ? [...suggestedTags].slice(0, 6) : void 0,
    queryTerms: query ? query.split(/\s+/).filter(Boolean) : [],
    usedTags: tags
  };
  const rendered = renderNoteFind(combined, {
    maxChars,
    formatPath: (p) => {
      const owner = pathOwner.get(p);
      return owner ? formatSnapshotPath(owner, p, true) : p;
    }
  });
  console.log(truncateOutput(rendered, maxChars));
}

// cli-read-commands.ts
var fs6 = __toESM(require("node:fs"));

// src/core/resolve.ts
var DEFAULT_MAX_DEPTH = 3;
var DEFAULT_MAX_CHARS2 = 2e4;
function shortenPath(path11) {
  const normalized = path11.replace(/\\/g, "/");
  const parts = normalized.split("/");
  if (parts.length <= 2) {
    return normalized;
  }
  return parts.slice(-2).join("/");
}
function renderCandidate(result, options, heading) {
  const block = result.parsed.blocks[result.blockIndex];
  if (!block) {
    return `${heading}
${t("(block data missing)")}`;
  }
  const { text, size } = renderBlockTreeWithSize(result.parsed, result.blockIndex, options);
  const lines = [
    heading,
    t("Source: `{0}` lines {1}\u2013{2}", shortenPath(result.location.path), block.startLine + 1, block.endLine + 1),
    t("Size: {0} lines / {1} characters", size.lines, size.chars),
    "",
    text
  ];
  return lines.join("\n");
}
function collectReferencesWithin(index, result) {
  const block = result.parsed.blocks[result.blockIndex];
  if (!block) {
    return [];
  }
  const references = result.parsed.references;
  let low = 0;
  let high = references.length;
  while (low < high) {
    const mid = low + high >>> 1;
    const hit = references[mid];
    if (hit !== void 0 && hit.line < block.startLine) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  const collected = [];
  const seen = /* @__PURE__ */ new Set();
  for (let index2 = low; index2 < references.length; index2++) {
    const hit = references[index2];
    if (!hit || hit.line > block.endLine) {
      break;
    }
    const key = `${hit.uuid}@${hit.line}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    collected.push({ uuid: hit.uuid, line: hit.line });
  }
  void index;
  return collected;
}
function resolveInternal(index, uuid, depth, options, visited, budget) {
  const normalized = uuid.toLowerCase();
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  if (budget.remaining <= 0) {
    return { uuid: normalized, text: "", truncated: true, notFound: false, duplicateCount: 0 };
  }
  if (visited.has(normalized)) {
    return {
      uuid: normalized,
      text: t(
        "### Block `{0}`\n(circular reference: this block is already in the current expansion path, skipped)",
        normalized
      ),
      truncated: false,
      notFound: false,
      duplicateCount: 0
    };
  }
  const candidates = index.lookupBlocks(normalized);
  if (candidates.length === 0) {
    return {
      uuid: normalized,
      text: t(
        "### Block `{0}`\n\u26A0 No block found for this UUID. Possible reasons: the block was deleted, the reference comes from another graph, or the block never had a saved ID.",
        normalized
      ),
      truncated: false,
      notFound: true,
      duplicateCount: 0
    };
  }
  const duplicateCount = candidates.length > 1 ? candidates.length : 0;
  const sections = [];
  if (duplicateCount > 0) {
    sections.push(
      t(
        "### Block `{0}`\n\u26A0 This UUID is defined in {1} places; all candidates are listed below. This usually means the note was copied and pasted \u2014 use the content to judge which one you need.",
        normalized,
        duplicateCount
      )
    );
  }
  const nextVisited = new Set(visited);
  nextVisited.add(normalized);
  for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
    const candidate = candidates[candidateIndex];
    if (!candidate) {
      continue;
    }
    const heading = duplicateCount > 0 ? t("#### Candidate {0} / {1}", candidateIndex + 1, candidates.length) : t("### Block `{0}`", normalized);
    const rendered = renderCandidate(candidate, options, heading);
    if (rendered.length > budget.remaining) {
      sections.push(
        rendered.slice(0, Math.max(budget.remaining, 0)) + "\n" + t("(content too large, truncated)")
      );
      budget.remaining = 0;
      continue;
    }
    budget.remaining -= rendered.length;
    sections.push(rendered);
    if (depth >= maxDepth) {
      continue;
    }
    const nested = collectReferencesWithin(index, candidate);
    if (nested.length === 0) {
      continue;
    }
    const nestedSections = [];
    for (const reference of nested) {
      if (budget.remaining <= 0) {
        break;
      }
      const child = resolveInternal(index, reference.uuid, depth + 1, options, nextVisited, budget);
      if (!child.text) {
        continue;
      }
      nestedSections.push(
        t("##### \u21B3 Expansion of the reference at line {0} `{1}`", reference.line + 1, reference.uuid),
        child.text
      );
    }
    if (nestedSections.length > 0) {
      sections.push("", t("**The following blocks are also referenced inside this block subtree:**"), "", ...nestedSections);
    }
  }
  const text = sections.join("\n\n");
  return {
    uuid: normalized,
    text,
    truncated: budget.remaining <= 0,
    notFound: false,
    duplicateCount
  };
}
function resolveBlock(index, uuid, options = {}) {
  const budget = { remaining: options.maxChars ?? DEFAULT_MAX_CHARS2 };
  return resolveInternal(index, uuid, 0, options, /* @__PURE__ */ new Set(), budget);
}
function resolveBlocks(index, uuids, options = {}) {
  const budget = { remaining: options.maxChars ?? DEFAULT_MAX_CHARS2 };
  const results = [];
  for (const uuid of uuids) {
    if (budget.remaining <= 0) {
      results.push({
        uuid: uuid.toLowerCase(),
        text: t("(output budget for this call is exhausted; this UUID was not resolved)"),
        truncated: true,
        notFound: false,
        duplicateCount: 0
      });
      continue;
    }
    results.push(resolveInternal(index, uuid, 0, options, /* @__PURE__ */ new Set(), budget));
  }
  return results;
}

// src/core/expandNote.ts
function expandStartMarker(uuid) {
  return t("\u2500\u2500 Block reference (({0})) expanded \u2500\u2500", uuid);
}
function expandEndMarker() {
  return t("\u2500\u2500 End of expansion \u2500\u2500");
}
function buildExpandedNoteWithBudget(input, options) {
  const hitsByLine = /* @__PURE__ */ new Map();
  for (const hit of input.references) {
    const existing = hitsByLine.get(hit.line);
    if (existing) {
      existing.push(hit);
    } else {
      hitsByLine.set(hit.line, [hit]);
    }
  }
  const out = [];
  let usedChars = 0;
  let expandedCount = 0;
  let sourceTruncatedAt = -1;
  const skipped = [];
  const push = (line) => {
    out.push(line);
    usedChars += line.length + 1;
  };
  if (options.includeHeader) {
    const name = options.fileName ?? t("current note");
    push(t("<!-- Generated by Block Reference Interpreter: AI-readable version of {0} -->", name));
    push("");
    push(
      t(
        "**Note**: every `((uuid))` block reference in the original text is expanded in place below; the original lines are left unchanged. {0} references in total.",
        input.references.length
      )
    );
    push("");
    push("---");
    push("");
  }
  for (let lineNumber = 0; lineNumber < input.lines.length; lineNumber++) {
    const sourceLine = input.lines[lineNumber] ?? "";
    if (options.maxChars !== void 0 && usedChars + sourceLine.length > options.maxChars) {
      sourceTruncatedAt = lineNumber;
      for (let rest = lineNumber; rest < input.lines.length; rest++) {
        for (const hit of hitsByLine.get(rest) ?? []) {
          if (!skipped.some((entry) => entry.uuid === hit.uuid && entry.line === hit.line)) {
            skipped.push({ uuid: hit.uuid, line: hit.line });
          }
        }
      }
      break;
    }
    push(sourceLine);
    const hits = hitsByLine.get(lineNumber);
    if (!hits || hits.length === 0) {
      continue;
    }
    const expanded = /* @__PURE__ */ new Set();
    for (const hit of hits) {
      if (expanded.has(hit.uuid)) {
        continue;
      }
      expanded.add(hit.uuid);
      if (options.maxChars !== void 0 && usedChars >= options.maxChars && expandedCount > 0) {
        skipped.push({ uuid: hit.uuid, line: hit.line });
        continue;
      }
      const content = options.resolve(hit.uuid);
      if (!content) {
        continue;
      }
      if (options.maxChars !== void 0 && expandedCount > 0 && usedChars + content.length > options.maxChars) {
        skipped.push({ uuid: hit.uuid, line: hit.line });
        continue;
      }
      push("");
      push(expandStartMarker(hit.uuid));
      push(content);
      push(expandEndMarker());
      push("");
      expandedCount++;
    }
  }
  if (skipped.length > 0) {
    const previewCount = 10;
    const shownLines = skipped.slice(0, previewCount).map((entry) => entry.line + 1).join(", ");
    const moreSuffix = skipped.length > previewCount ? t(" ({0} in total)", skipped.length) : "";
    push("---");
    push("");
    push(
      t(
        "**\u26A0 Output budget reached; the following block references were not expanded** (lines: {0}{1}).",
        shownLines,
        moreSuffix
      )
    );
    push(
      t(
        "To read them, call the `blockRef` tool with each UUID, or use `mode:list` first to get the full list."
      )
    );
    push("");
  }
  if (sourceTruncatedAt >= 0) {
    push(
      t(
        "**\u26A0 The original text was also truncated at line {0}** (output budget exceeded).",
        sourceTruncatedAt + 1
      )
    );
    push(
      t(
        "For the complete text, use `mode:list` to see only the reference list, then read specific blocks with `blockRef`."
      )
    );
    push("");
  }
  return { text: out.join("\n"), expandedCount, skipped };
}

// src/core/lineSlice.ts
function alignToBlocks(parsed, startLine, endLine) {
  let alignedStart = startLine;
  let ownerOfStart = -1;
  for (let index = 0; index < parsed.blocks.length; index++) {
    const block = parsed.blocks[index];
    if (!block) {
      continue;
    }
    if (startLine >= block.startLine && startLine <= block.endLine) {
      if (ownerOfStart === -1 || block.indent >= (parsed.blocks[ownerOfStart]?.indent ?? -1)) {
        ownerOfStart = index;
      }
    }
  }
  if (ownerOfStart >= 0) {
    const owner = parsed.blocks[ownerOfStart];
    if (owner && owner.startLine < alignedStart) {
      alignedStart = owner.startLine;
    }
  }
  let alignedEnd = endLine;
  let ownerOfEnd = -1;
  for (let index = 0; index < parsed.blocks.length; index++) {
    const block = parsed.blocks[index];
    if (!block) {
      continue;
    }
    if (endLine >= block.startLine && endLine <= block.endLine) {
      if (ownerOfEnd === -1 || block.indent >= (parsed.blocks[ownerOfEnd]?.indent ?? -1)) {
        ownerOfEnd = index;
      }
    }
  }
  if (ownerOfEnd >= 0) {
    const owner = parsed.blocks[ownerOfEnd];
    if (owner && owner.endLine > alignedEnd) {
      alignedEnd = owner.endLine;
    }
  }
  const blockIndexes = [];
  for (let index = 0; index < parsed.blocks.length; index++) {
    const block = parsed.blocks[index];
    if (!block) {
      continue;
    }
    if (block.endLine < alignedStart || block.startLine > alignedEnd) {
      continue;
    }
    blockIndexes.push(index);
  }
  return { startLine: alignedStart, endLine: alignedEnd, blockIndexes };
}
function sliceLines(parsed, startLine, endLine, options = {}) {
  const total = parsed.lines.length;
  let from = Math.max(0, Math.min(startLine, endLine));
  let to = Math.min(total - 1, Math.max(startLine, endLine));
  if (from > to || total === 0) {
    return {
      startLine: 0,
      endLine: -1,
      expanded: false,
      lines: [],
      references: [],
      absoluteReferences: [],
      blockIndexes: []
    };
  }
  const expand = options.expandToBlockBoundary ?? true;
  let blockIndexes = [];
  const requestedFrom = from;
  const requestedTo = to;
  if (expand) {
    const aligned = alignToBlocks(parsed, from, to);
    from = Math.max(0, Math.min(aligned.startLine, total - 1));
    to = Math.min(total - 1, Math.max(aligned.endLine, from));
    blockIndexes = aligned.blockIndexes;
  } else {
    for (let index = 0; index < parsed.blocks.length; index++) {
      const block = parsed.blocks[index];
      if (!block) {
        continue;
      }
      if (block.endLine < from || block.startLine > to) {
        continue;
      }
      blockIndexes.push(index);
    }
  }
  const absoluteReferences = parsed.references.filter((hit) => hit.line >= from && hit.line <= to);
  const references = absoluteReferences.map((hit) => ({
    ...hit,
    line: hit.line - from
  }));
  return {
    startLine: from,
    endLine: to,
    expanded: from !== requestedFrom || to !== requestedTo,
    lines: parsed.lines.slice(from, to + 1),
    references,
    absoluteReferences,
    blockIndexes
  };
}

// cli-read-commands.ts
function cmdBlockRef(args, contexts) {
  const { positional, opts } = args;
  const graphSelector = str(opts.graph);
  const isMulti = contexts.length > 1;
  const maxDepth = Math.trunc(parseNonNegativeNumber(opts.depth, "--depth", 3));
  if (str(opts.file) && opts.start !== void 0) {
    const rawStart = num(opts.start);
    if (rawStart === void 0 || rawStart < 1) {
      throw new Error(`\u53C2\u6570 --start \u5FC5\u987B\u662F >= 1 \u7684\u884C\u53F7\uFF0C\u6536\u5230\uFF1A${String(opts.start)}`);
    }
    const rawEnd = opts.end !== void 0 ? num(opts.end) : void 0;
    if (opts.end !== void 0 && (rawEnd === void 0 || rawEnd < 1)) {
      throw new Error(`\u53C2\u6570 --end \u5FC5\u987B\u662F >= 1 \u7684\u884C\u53F7\uFF0C\u6536\u5230\uFF1A${String(opts.end)}`);
    }
    if (rawEnd !== void 0 && rawEnd < rawStart) {
      throw new Error(`\u53C2\u6570 --end\uFF08${rawEnd}\uFF09\u4E0D\u80FD\u5C0F\u4E8E --start\uFF08${rawStart}\uFF09`);
    }
    const resolved = resolveCliFile(contexts, str(opts.file), graphSelector, opts);
    const { ctx, rel, absPath, displayPath } = resolved;
    const lineContent = fs6.readFileSync(absPath, "utf8");
    const lineParsed = parseMarkdown(rel, lineContent, { tabSize: 4 });
    const startLine = Math.trunc(rawStart) - 1;
    if (startLine >= lineParsed.lines.length) {
      throw new Error(
        `\u8D77\u59CB\u884C ${startLine + 1} \u8D85\u51FA\u8BE5\u7B14\u8BB0\uFF08\u5171 ${lineParsed.lines.length} \u884C\uFF09`
      );
    }
    const endLine = rawEnd !== void 0 ? Math.trunc(rawEnd) - 1 : Math.max(0, lineParsed.lines.length - 1);
    const slice = sliceLines(lineParsed, startLine, endLine);
    if (slice.lines.length === 0) {
      throw new Error(`\u8BF7\u6C42\u7684\u884C\u8303\u56F4\u8D85\u51FA\u8BE5\u7B14\u8BB0\uFF08\u5171 ${lineParsed.lines.length} \u884C\uFF09`);
    }
    const lineStart = [rel];
    const missingInOwner = [];
    for (const hit of slice.references) {
      const targets = ownGet(ctx.index.ids, hit.uuid) ?? [];
      if (targets.length > 0) {
        for (const target of targets) lineStart.push(target);
      } else {
        missingInOwner.push(hit.uuid);
      }
    }
    const lineGraph = loadPartial(ctx.root, ctx.index, lineStart, maxDepth);
    const lineBudget = parsePositiveInt(opts.max, "--max", 2e4);
    const lineResult = buildExpandedNoteWithBudget(
      { lines: slice.lines, references: slice.references },
      {
        includeHeader: false,
        maxChars: lineBudget,
        resolve: (uuid) => resolveBlock(lineGraph, uuid, {
          includeChildren: true,
          maxDepth,
          maxChars: Math.min(lineBudget, 8e3)
        }).text
      }
    );
    const header = [
      `${displayPath} \u7B2C ${slice.startLine + 1}\u2013${slice.endLine + 1} \u884C\uFF08\u5171 ${slice.lines.length} \u884C\uFF09`,
      slice.expanded ? "\uFF08\u5DF2\u5BF9\u9F50\u5230\u5B8C\u6574\u5757\u8FB9\u754C\uFF09" : "",
      `\u672C\u8303\u56F4\u5185 ${slice.absoluteReferences.length} \u5904\u5F15\u7528\uFF0C\u5C55\u5F00 ${lineResult.expandedCount} \u5904\u3002`
    ].filter(Boolean).join("\n");
    if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);
    const crossHints = formatCrossGraphHints(contexts, ctx, missingInOwner);
    const suffix = crossHints.length > 0 ? `

${crossHints.join("\n")}` : "";
    console.log(
      `${header}

\u2500\u2500 \u7B2C ${slice.startLine + 1}\u2013${slice.endLine + 1} \u884C\u539F\u6587 \u2500\u2500
${lineResult.text}${suffix}`
    );
    if (lineResult.skipped.length > 0) {
      console.error(
        `
[\u9884\u7B97\u4E0D\u8DB3\uFF0C${lineResult.skipped.length} \u5904\u5F15\u7528\u672A\u5C55\u5F00\u3002\u7F29\u5C0F\u884C\u8303\u56F4\uFF0C\u6216\u7528 blockRef \u6309 UUID \u5355\u72EC\u8BFB\u3002]`
      );
    }
    return;
  }
  const uuids = dedupeUuids(positional);
  if (uuids.length === 0) {
    if (str(opts.file)) {
      throw new Error(
        '\u6309\u884C\u8BFB\u9700\u8981 --start\uFF1A\u4F8B\u5982 blockRef --file "pages/\u793A\u4F8B\u7B14\u8BB0.md" --start 100 --end 120'
      );
    }
    throw new Error("\u9700\u8981\u81F3\u5C11\u4E00\u4E2A UUID\uFF0C\u6216\u7528 --file + --start \u6309\u884C\u8BFB");
  }
  const scoped = resolveScopedContexts(contexts, graphSelector);
  const totalBudget = parsePositiveInt(opts.max, "--max", 6e4);
  const findMissing = () => uuids.filter((u) => !scoped.some((ctx) => (ownGet(ctx.index.ids, u)?.length ?? 0) > 0));
  let missing = findMissing();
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
  if (!isMulti || scoped.length === 1) {
    const ctx = scoped[0];
    const rels = [];
    for (const u of uuids) {
      const list = ownGet(ctx.index.ids, u);
      if (list && list.length > 0) rels.push(...list);
    }
    const graph = loadPartial(ctx.root, ctx.index, rels, maxDepth);
    const results = resolveBlocks(graph, uuids, {
      includeChildren: !opts.compact,
      compact: !!opts.compact,
      maxDepth,
      maxChars: totalBudget
    });
    const sections2 = results.map((r) => r.text);
    if (missing.length > 0) {
      const hintLines = isMulti ? missing.map((u) => {
        const others = findUuidInOtherGraphs(
          contexts,
          /* @__PURE__ */ new Set([ctx.canonicalKey]),
          u
        );
        return others.length > 0 ? `- ${u}\uFF08\u63D0\u793A\uFF1A\u5B58\u5728\u4E8E\u5176\u4ED6\u5DF2\u52A0\u8F7D\u56FE\u8C31\uFF1A${others.join("\u3001")}\uFF0C\u8DE8\u56FE\u8C31\u4E0D\u6E32\u67D3\uFF09` : `- ${u}`;
      }) : missing.map((u) => `- ${u}`);
      sections2.push(
        `\u4EE5\u4E0B UUID \u5728${isMulti ? `\u56FE\u8C31 [${ctx.displayName}]` : "\u7B14\u8BB0\u5E93"}\u4E2D\u4E0D\u5B58\u5728\uFF08\u53EF\u80FD\u662F\u8FC7\u671F\u5F15\u7528\uFF09\uFF1A
${hintLines.join("\n")}`
      );
    }
    console.log(sections2.join("\n\n"));
    return;
  }
  let remainingBudget = totalBudget;
  const sections = [];
  const scopedKeys = new Set(scoped.map((c) => c.canonicalKey));
  for (const uuid of uuids) {
    if (remainingBudget <= 0) {
      sections.push("\uFF08\u672C\u6B21\u8C03\u7528\u7684\u8F93\u51FA\u9884\u7B97\u5DF2\u7528\u5C3D\uFF0C\u540E\u7EED UUID \u672A\u89E3\u6790\u3002\uFF09");
      break;
    }
    const matchingCtxs = scoped.filter((ctx) => (ownGet(ctx.index.ids, uuid)?.length ?? 0) > 0);
    if (matchingCtxs.length === 0) {
      continue;
    }
    for (const ctx of matchingCtxs) {
      const prefix = `**[${ctx.displayName}]**

`;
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
        maxChars: blockBudget
      });
      if (!res.text) {
        remainingBudget = 0;
        break;
      }
      const entryText = `${prefix}${res.text}`;
      sections.push(entryText);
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
      return others.length > 0 ? `- ${u}\uFF08\u63D0\u793A\uFF1A\u5B58\u5728\u4E8E\u5176\u4ED6\u5DF2\u52A0\u8F7D\u56FE\u8C31\uFF1A${others.join("\u3001")}\uFF0C\u8DE8\u56FE\u8C31\u4E0D\u6E32\u67D3\uFF09` : `- ${u}`;
    });
    sections.push(
      `\u4EE5\u4E0B UUID \u5728\u76EE\u6807\u56FE\u8C31\u4E2D\u4E0D\u5B58\u5728\uFF08\u53EF\u80FD\u662F\u8FC7\u671F\u5F15\u7528\uFF09\uFF1A
${hintLines.join("\n")}`
    );
  }
  console.log(sections.join("\n\n"));
}
function cmdBlockNote(args, contexts) {
  const { positional, opts } = args;
  const graphSelector = str(opts.graph);
  const resolved = resolveCliFile(contexts, positional[0] ?? "", graphSelector, opts);
  const { ctx, rel, absPath, displayPath } = resolved;
  const content = fs6.readFileSync(absPath, "utf8");
  const parsed = parseMarkdown(rel, content, { tabSize: 4 });
  const start = [rel];
  for (const hit of parsed.references) {
    for (const target of ownGet(ctx.index.ids, hit.uuid) ?? []) start.push(target);
  }
  const maxDepth = Math.trunc(parseNonNegativeNumber(opts.depth, "--depth", 3));
  const graph = loadPartial(ctx.root, ctx.index, start, maxDepth);
  if (opts.summary) {
    const parts = [
      `# ${displayPath}`,
      `${parsed.lines.length} \u884C\u539F\u6587\uFF0C\u5171 ${parsed.references.length} \u5904\u5757\u5F15\u7528\u3002`
    ];
    if (parsed.references.length === 0) {
      parts.push("\u8FD9\u7BC7\u7B14\u8BB0\u6CA1\u6709\u5757\u5F15\u7528\u3002");
      console.log(parts.join("\n\n"));
      return;
    }
    parts.push(
      "\u6BCF\u5904\u5F15\u7528\u53EA\u7ED9\u76EE\u6807\u5757\u9996\u884C\u4E0E\u89C4\u6A21\u3002\u8981\u8BFB\u5168\u6587\u7528 blockRef \u4F20 UUID\uFF0C\u6216\u6309\u884C\u8BFB\u7528 --start/--end\u3002"
    );
    const items = [];
    const excludeOwner = /* @__PURE__ */ new Set([ctx.canonicalKey]);
    for (const hit of parsed.references) {
      const targets = ownGet(ctx.index.ids, hit.uuid) ?? [];
      if (targets.length === 0) {
        const others = contexts.length > 1 ? findUuidInOtherGraphs(contexts, excludeOwner, hit.uuid) : [];
        const hint = others.length > 0 ? `\uFF08\u6CE8\uFF1A\u5B58\u5728\u4E8E\u56FE\u8C31 ${others.join("\u3001")}\uFF0C\u8DE8\u56FE\u8C31\u4E0D\u6E32\u67D3\uFF09` : "";
        items.push(`- \u7B2C ${hit.line + 1} \u884C \`${hit.uuid}\` \u2192 \u26A0 \u76EE\u6807\u5757\u4E0D\u5B58\u5728${hint}`);
        continue;
      }
      const targetRel = targets[0];
      const targetParsed = graph.getParsedFile(targetRel);
      if (!targetParsed) {
        items.push(`- \u7B2C ${hit.line + 1} \u884C \`${hit.uuid}\` \u2192 \uFF08\u5757\u6570\u636E\u7F3A\u5931\uFF09`);
        continue;
      }
      const blockIndex = (targetParsed.blocksById.get(hit.uuid) ?? [])[0];
      if (blockIndex === void 0) {
        items.push(`- \u7B2C ${hit.line + 1} \u884C \`${hit.uuid}\` \u2192 \u26A0 \u76EE\u6807\u5757\u4E0D\u5B58\u5728`);
        continue;
      }
      const block = targetParsed.blocks[blockIndex];
      const title = block ? getBlockTitle(block.ownLines[0] ?? "") : "";
      const size = block ? measureSubtree(targetParsed, blockIndex) : { lines: 0, chars: 0 };
      const childCount = block ? block.children.length : 0;
      const dup = targets.length > 1 ? `\uFF08\u53E6\u6709 ${targets.length - 1} \u5904\u91CD\u590D\u5B9A\u4E49\uFF09` : "";
      items.push(
        `- \u7B2C ${hit.line + 1} \u884C \`${hit.uuid}\` \u2192 ${title} (${childCount} \u5B50\u5757, ${size.chars} \u5B57\u7B26)${dup}`
      );
    }
    parts.push(items.join("\n"));
    const body = parts.join("\n\n");
    const cap = 20600;
    if (body.length > cap) {
      const kept = body.slice(0, cap);
      const lastBreak = kept.lastIndexOf("\n");
      const clipped = lastBreak > 0 ? kept.slice(0, lastBreak) : kept;
      const shown = clipped.split("\n").filter((l) => l.startsWith("- \u7B2C ")).length;
      console.log(
        clipped + `

\u26A0 \u5171 ${parsed.references.length} \u5904\u5F15\u7528\uFF0C\u53EA\u663E\u793A\u4E86 ${shown} \u5904\uFF08\u8F93\u51FA\u4E0A\u9650\uFF09\u3002\u8981\u770B\u5B8C\u6574\u6E05\u5355\uFF0C\u6309\u884C\u5206\u6BB5\u8BFB\u8FD9\u7BC7\u7B14\u8BB0\uFF0C\u6216\u7528 blockRef \u9010\u4E2A\u8BFB\u3002`
      );
      return;
    }
    if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);
    console.log(body);
    return;
  }
  const budget = parsePositiveInt(opts.max, "--max", 6e4);
  const missingInOwner = parsed.references.filter((hit) => (ownGet(ctx.index.ids, hit.uuid)?.length ?? 0) === 0).map((hit) => hit.uuid);
  const result = buildExpandedNoteWithBudget(
    { lines: parsed.lines, references: parsed.references },
    {
      includeHeader: true,
      fileName: displayPath,
      maxChars: budget,
      resolve: (uuid) => resolveBlock(graph, uuid, {
        includeChildren: true,
        maxDepth,
        maxChars: Math.min(budget, 8e3)
      }).text
    }
  );
  if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);
  const crossHints = formatCrossGraphHints(contexts, ctx, missingInOwner);
  const suffix = crossHints.length > 0 ? `

${crossHints.join("\n")}` : "";
  console.log(`${result.text}${suffix}`);
  if (result.skipped.length > 0) {
    console.error(
      `
[\u9884\u7B97\u4E0D\u8DB3\uFF0C${result.skipped.length} \u5904\u5F15\u7528\u672A\u5C55\u5F00\uFF0C\u884C\u53F7\uFF1A${result.skipped.map((s) => s.line + 1).join(", ")}]`
    );
  }
}

// cli-query-commands.ts
var fs7 = __toESM(require("node:fs"));
var path10 = __toESM(require("node:path"));

// src/core/blockIdentity.ts
var import_node_crypto = require("node:crypto");
var UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var ID_PROPERTY_PATTERN = /^([ \t]*)id::[ \t]*(.*?)[ \t]*$/i;
function isUuid(value) {
  return UUID_PATTERN.test(value.trim());
}
function toCanonicalUuid(value) {
  const trimmed = value.trim();
  return UUID_PATTERN.test(trimmed) ? trimmed.toLowerCase() : null;
}
function uuidVersion(value) {
  const canonical = toCanonicalUuid(value);
  if (!canonical) {
    return null;
  }
  return Number.parseInt(canonical.charAt(14), 16);
}
function generateBlockUuid(options = {}) {
  const isTaken = options.isTaken ?? (() => false);
  const generate = options.generate ?? import_node_crypto.randomUUID;
  const maxAttempts = options.maxAttempts ?? 64;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = generate().trim().toLowerCase();
    if (!UUID_PATTERN.test(candidate)) {
      continue;
    }
    if (!isTaken(candidate)) {
      return candidate;
    }
  }
  throw new Error(`\u8FDE\u7EED ${maxAttempts} \u6B21\u672A\u80FD\u751F\u6210\u552F\u4E00 UUID`);
}
function formatIdPropertyLine(uuid, indent = "") {
  return `${indent}id:: ${uuid.trim()}`;
}
function formatBlockRef(value, kind = "inline") {
  const id = value.trim();
  return kind === "embed" ? `{{embed ((${id}))}}` : `((${id}))`;
}
function parseIdPropertyLine(line) {
  const match = line.match(ID_PROPERTY_PATTERN);
  if (!match) {
    return null;
  }
  return {
    raw: line,
    indent: match[1] ?? "",
    value: (match[2] ?? "").trim()
  };
}

// src/core/idInsertionLocate.ts
function locateOwnLines(parsed, block) {
  const first = block.ownLines[0];
  if (first === void 0) {
    return [];
  }
  if (block.ownLines.length === 1) {
    return [{ line: block.startLine, text: first }];
  }
  const result = [];
  let cursor = block.startLine;
  for (const text of block.ownLines) {
    let found = -1;
    for (let line = cursor; line <= block.endLine; line++) {
      if ((parsed.lines[line] ?? "") === text) {
        found = line;
        break;
      }
    }
    if (found === -1) {
      return [];
    }
    result.push({ line: found, text });
    cursor = found + 1;
  }
  return result;
}
function computePropertyGroup(block, located) {
  let endLine = block.startLine;
  let indent = null;
  const lines = /* @__PURE__ */ new Set();
  for (let index = 1; index < located.length; index++) {
    const entry = located[index];
    if (!entry) {
      break;
    }
    if (isBlankLine(entry.text)) {
      break;
    }
    if (!isBlockPropertyLine(entry.text)) {
      break;
    }
    endLine = entry.line;
    indent ??= entry.text.match(/^[ \t]*/)?.[0] ?? "";
    lines.add(entry.line);
  }
  return { endLine, indent, lines };
}
function findBlockOwnEndLine(parsed, block) {
  let end = block.endLine;
  for (const childIndex of block.children) {
    const child = parsed.blocks[childIndex];
    if (child && child.startLine > block.startLine) {
      end = Math.min(end, child.startLine - 1);
    }
  }
  return end;
}

// src/core/blockSearch.ts
function splitTerms(query) {
  return query.trim().toLowerCase().split(/\s+/).filter((term) => term.length > 0);
}
function countSubtree(parsed, blockIndex) {
  let count = 0;
  const stack = [...parsed.blocks[blockIndex]?.children ?? []];
  while (stack.length > 0) {
    const index = stack.pop();
    if (index === void 0) {
      continue;
    }
    count++;
    stack.push(...parsed.blocks[index]?.children ?? []);
  }
  return count;
}
function findAnyId(block) {
  for (let index = 1; index < block.ownLines.length; index++) {
    const parsed = parseIdPropertyLine(block.ownLines[index] ?? "");
    if (parsed && parsed.value.length > 0) {
      return parsed.value;
    }
  }
  return void 0;
}
function scoreCandidate(titleLower, allInTitle, allInContent, terms) {
  if (terms.length === 0) {
    return 0;
  }
  const joined = terms.join(" ");
  if (allInTitle) {
    if (titleLower.trim() === joined) {
      return 100;
    }
    if (titleLower.trim().startsWith(joined)) {
      return 80;
    }
    return 60;
  }
  if (allInContent) {
    return 30;
  }
  return 0;
}
function headingLevelOf(title) {
  const match = /^(#{1,6})\s/.exec(title.trim());
  return match?.[1]?.length ?? 0;
}
function searchBlocks(index, options) {
  const terms = splitTerms(options.query);
  if (terms.length === 0 && !options.filePath) {
    return [];
  }
  const limit = Math.max(1, Math.min(options.limit ?? 10, 200));
  const paths = options.filePath ? [options.filePath] : [.../* @__PURE__ */ new Set([...index.listFiles(), ...options.overrides?.keys() ?? []])];
  const candidates = [];
  for (const path11 of paths) {
    const parsed = options.overrides?.get(path11) ?? index.getParsedFile(path11);
    if (!parsed) {
      continue;
    }
    for (let blockIndex = 0; blockIndex < parsed.blocks.length; blockIndex++) {
      const block = parsed.blocks[blockIndex];
      if (!block) {
        continue;
      }
      const title = getBlockTitle(block.ownLines[0] ?? "");
      const titleLower = title.toLowerCase();
      if (options.headingsOnly === true) {
        const level = headingLevelOf(title);
        if (level === 0) {
          continue;
        }
        if (options.headingLevel !== void 0 && level !== options.headingLevel) {
          continue;
        }
      }
      const allInTitle = terms.length === 0 || terms.every((term) => titleLower.includes(term));
      const contentText = options.includeContent === true && terms.length > 0 ? block.ownLines.join("\n").toLowerCase() : "";
      const allInContent = terms.length > 0 && options.includeContent === true && terms.every((term) => contentText.includes(term));
      if (!allInTitle && !allInContent) {
        continue;
      }
      let contentLine;
      let matchedIn = "title";
      if (!allInTitle) {
        matchedIn = "content";
        const located = locateOwnLines(parsed, block);
        contentLine = located.find(
          (entry, index2) => index2 > 0 && terms.every((term) => entry.text.toLowerCase().includes(term))
        )?.line;
      }
      const anyId = findAnyId(block);
      const uuid = block.id;
      const invalidId = anyId && !uuid ? anyId : void 0;
      candidates.push({
        path: path11,
        blockIndex,
        startLine: block.startLine,
        title,
        uuid,
        invalidId,
        needsId: anyId === void 0,
        pathText: buildBlockPath(parsed, blockIndex, {
          maxDepth: options.pathDepth ?? 3
        }),
        subtreeSize: countSubtree(parsed, blockIndex),
        matchedIn,
        contentLine,
        score: scoreCandidate(titleLower, allInTitle, allInContent, terms)
      });
    }
  }
  candidates.sort(
    (a, b) => b.score - a.score || a.path.localeCompare(b.path) || a.startLine - b.startLine
  );
  return candidates.slice(0, limit);
}

// src/core/idInsertionPatch.ts
function buildInsertPatch(lines, insertAfterLine, propertyLine) {
  return buildInsertLinesPatch(lines, insertAfterLine, [propertyLine]);
}
function buildInsertLinesPatch(lines, insertAfterLine, insertLines) {
  if (insertLines.length === 0) {
    const unchanged = lines[insertAfterLine] ?? "";
    return { oldText: unchanged, newText: unchanged };
  }
  const inserted = insertLines.join("\n");
  const fullText = lines.join("\n");
  let start = insertAfterLine;
  let end = insertAfterLine;
  let oldText = lines[insertAfterLine] ?? "";
  let occurrences = countLineBlockOccurrences(fullText, oldText);
  while (occurrences > 1) {
    if (start > 0) {
      start--;
    } else if (end < lines.length - 1) {
      end++;
    } else {
      break;
    }
    oldText = lines.slice(start, end + 1).join("\n");
    occurrences = countLineBlockOccurrences(fullText, oldText);
  }
  const before = lines.slice(start, insertAfterLine + 1).join("\n");
  const hasAfter = end > insertAfterLine;
  const after = hasAfter ? lines.slice(insertAfterLine + 1, end + 1).join("\n") : "";
  const newText = hasAfter ? `${before}
${inserted}
${after}` : `${before}
${inserted}`;
  return { oldText, newText };
}
function countLineBlockOccurrences(fullText, oldText) {
  if (oldText.length === 0) {
    return 0;
  }
  let count = 0;
  let from = 0;
  while (from <= fullText.length - oldText.length) {
    const found = fullText.indexOf(oldText, from);
    if (found === -1) {
      break;
    }
    const beforeOk = found === 0 || fullText[found - 1] === "\n";
    const after = found + oldText.length;
    const afterOk = after === fullText.length || fullText[after] === "\n";
    if (beforeOk && afterOk) {
      count++;
    }
    from = found + Math.max(1, oldText.length);
  }
  return count;
}

// src/core/idInsertion.ts
function buildIdInsertionPlan(parsed, blockIndex, options = {}) {
  const block = parsed.blocks[blockIndex];
  if (!block) {
    return { kind: "reject", reason: "no-block" };
  }
  const firstLine = parsed.lines[block.startLine] ?? "";
  const tabSize = options.tabSize ?? 4;
  const eol = options.eol ?? "\n";
  const located = locateOwnLines(parsed, block);
  if (located.length === 0) {
    return {
      kind: "reject",
      reason: "not-indexed",
      detail: "\u5757\u81EA\u8EAB\u884C\u4E0E\u539F\u6587\u65E0\u6CD5\u5BF9\u9F50"
    };
  }
  const propertyGroup = computePropertyGroup(block, located);
  const existingIds = collectExistingIds(located, propertyGroup, tabSize);
  if (existingIds.length > 0) {
    return { kind: "existing", ids: existingIds };
  }
  const blockLine = parseSourceBlockLine(firstLine);
  if (!blockLine) {
    return {
      kind: "reject",
      reason: block.parent === -1 ? "implicit" : "not-list-block"
    };
  }
  let uuid;
  if (options.uuid !== void 0) {
    const canonical = toCanonicalUuid(options.uuid);
    if (!canonical) {
      return { kind: "reject", reason: "invalid-uuid", detail: options.uuid };
    }
    uuid = canonical;
  } else {
    try {
      uuid = generateBlockUuid({
        isTaken: options.isUuidTaken,
        generate: options.generateUuid,
        maxAttempts: options.maxUuidAttempts
      });
    } catch (error) {
      return {
        kind: "reject",
        reason: "duplicate",
        detail: error instanceof Error ? error.message : String(error)
      };
    }
  }
  const firstLineFence = getOpeningFenceState(firstLine, tabSize);
  if (firstLineFence) {
    return planBlockEnd(parsed, block, blockLine, firstLineFence, uuid, eol, tabSize);
  }
  return planPropertyGroup(parsed, blockLine, propertyGroup, uuid, eol);
}
function collectExistingIds(located, propertyGroup, tabSize) {
  const ids = [];
  let fence = null;
  for (let index = 0; index < located.length; index++) {
    const entry = located[index];
    if (!entry) {
      continue;
    }
    if (index === 0) {
      fence = getOpeningFenceState(entry.text, tabSize);
      continue;
    }
    if (fence) {
      if (isClosingFence(entry.text, fence, tabSize)) {
        fence = null;
      }
      continue;
    }
    const opening = getOpeningFenceState(entry.text, tabSize);
    if (opening) {
      fence = opening;
      continue;
    }
    const parsedId = parseIdPropertyLine(entry.text);
    if (!parsedId) {
      continue;
    }
    ids.push({
      value: parsedId.value,
      line: entry.line,
      inPropertyGroup: propertyGroup.lines.has(entry.line),
      validUuid: isUuid(parsedId.value),
      warnings: []
    });
  }
  const multiple = ids.length > 1;
  for (const id of ids) {
    if (!id.validUuid) {
      id.warnings.push("invalid-id");
    }
    if (!id.inPropertyGroup) {
      id.warnings.push("id-not-in-property-group");
    }
    if (multiple) {
      id.warnings.push("multiple-ids");
    }
  }
  return ids;
}
function planPropertyGroup(parsed, blockLine, propertyGroup, uuid, eol) {
  const insertAfterLine = propertyGroup.endLine;
  const indent = propertyGroup.indent ?? `${blockLine.leadingWhitespace}  `;
  const propertyLine = formatIdPropertyLine(uuid, indent);
  const patch = buildInsertPatch(parsed.lines, insertAfterLine, propertyLine);
  return {
    kind: "insert",
    uuid,
    line: insertAfterLine + 1,
    propertyLine,
    insertText: propertyLine + eol,
    eol,
    position: "property-group",
    logseqCompatible: true,
    oldText: patch.oldText,
    newText: patch.newText
  };
}
function planBlockEnd(parsed, block, blockLine, fence, uuid, eol, tabSize) {
  const ownEndLine = findBlockOwnEndLine(parsed, block);
  let closed = false;
  for (let line = block.startLine + 1; line <= ownEndLine; line++) {
    if (isClosingFence(parsed.lines[line] ?? "", fence, tabSize)) {
      closed = true;
      break;
    }
  }
  if (!closed) {
    return { kind: "reject", reason: "unclosed-fence" };
  }
  const insertAfterLine = ownEndLine;
  const indent = `${blockLine.leadingWhitespace}  `;
  const propertyLine = formatIdPropertyLine(uuid, indent);
  const patch = buildInsertPatch(parsed.lines, insertAfterLine, propertyLine);
  return {
    kind: "insert",
    uuid,
    line: insertAfterLine + 1,
    propertyLine,
    insertText: propertyLine + eol,
    eol,
    position: "block-end",
    logseqCompatible: false,
    oldText: patch.oldText,
    newText: patch.newText
  };
}

// src/core/refAuditIds.ts
function hasZeroIndentId(parsed, block, id) {
  const blockIndent = parsed.lines[block.startLine]?.match(/^[ \t]*/)?.[0] ?? "";
  const idIndent = parsed.lines[id.line]?.match(/^[ \t]*/)?.[0] ?? "";
  return blockIndent.length === 0 && idIndent.length === 0;
}
function auditBlockIds(parsed, result, tabSize) {
  for (let blockIndex = 0; blockIndex < parsed.blocks.length; blockIndex++) {
    const block = parsed.blocks[blockIndex];
    if (!block) {
      continue;
    }
    const plan = buildIdInsertionPlan(parsed, blockIndex, {
      uuid: "00000000-0000-4000-8000-000000000000",
      tabSize
    });
    if (plan.kind !== "existing") {
      continue;
    }
    const firstLine = parsed.lines[block.startLine] ?? "";
    const fenceBlock = getOpeningFenceState(firstLine, tabSize) !== null;
    for (const id of plan.ids) {
      if (id.warnings.includes("multiple-ids")) {
        result.errors.push({
          severity: "error",
          code: "multiple-ids",
          message: t(
            "Block at line {0} has multiple id:: properties; it is ambiguous which one is authoritative.",
            block.startLine + 1
          ),
          line: block.startLine
        });
      }
      if (id.warnings.includes("invalid-id")) {
        result.warnings.push({
          severity: "warning",
          code: "invalid-id",
          message: t(
            "Block at line {0} has an id:: value that is not a standard UUID: `{1}`.",
            block.startLine + 1,
            id.value
          ),
          line: id.line
        });
      }
      if (id.warnings.includes("id-not-in-property-group")) {
        if (fenceBlock) {
          result.warnings.push({
            severity: "warning",
            code: "block-end-id",
            message: t(
              "Block at line {0} has its id:: after the code fence. Tine accepts this, but Logseq may not.",
              block.startLine + 1
            ),
            line: id.line
          });
        } else {
          result.errors.push({
            severity: "error",
            code: "id-not-in-property-group",
            message: t(
              "Block at line {0} has its id:: after body text or child blocks. Move it directly under the block first line.",
              block.startLine + 1
            ),
            line: id.line
          });
        }
      }
      if (uuidVersion(id.value) === 8) {
        result.warnings.push({
          severity: "warning",
          code: "runtime-v8-id",
          message: t(
            "Block at line {0} uses a v8-style UUID (`{1}`). It may be a Tine runtime ID rather than a persistent one.",
            block.startLine + 1,
            id.value
          ),
          line: id.line
        });
      }
      if (hasZeroIndentId(parsed, block, id)) {
        result.warnings.push({
          severity: "warning",
          code: "zero-indent-id",
          message: t(
            "Block at line {0} uses a zero-indent id:: (same indentation as the block bullet). Tine accepts it, but it is easy to break when the block moves.",
            block.startLine + 1
          ),
          line: id.line
        });
      }
    }
  }
}

// src/core/refAuditScan.ts
var STRICT_REFERENCE_PATTERN = /\(\(\s*([^()\n]*?)\s*\)\)|（（\s*([^（）\n]*?)\s*））/g;
function computeInlineCodeRanges2(line) {
  const ranges = [];
  let index = 0;
  while (index < line.length) {
    if (line[index] === "`") {
      const end = skipInlineCodeSpan(line, index);
      ranges.push([index, end]);
      index = end;
      continue;
    }
    index++;
  }
  return ranges;
}
function isInsideRanges2(ranges, position) {
  for (const [start, end] of ranges) {
    if (position >= start && position < end) {
      return true;
    }
  }
  return false;
}
function scanStrictReferences(lines, tabSize) {
  const references = [];
  let inFrontmatter = lines.length > 0 && (lines[0] ?? "").trim() === "---";
  let fence = null;
  for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
    const line = lines[lineNumber] ?? "";
    if (inFrontmatter) {
      const trimmed = line.trim();
      if (lineNumber > 0 && (trimmed === "---" || trimmed === "...")) {
        inFrontmatter = false;
      }
      continue;
    }
    if (fence) {
      if (isClosingFence(line, fence, tabSize)) {
        fence = null;
      }
      continue;
    }
    const opening = getOpeningFenceState(line, tabSize);
    if (opening) {
      fence = opening;
      continue;
    }
    const inlineCodeRanges = computeInlineCodeRanges2(line);
    STRICT_REFERENCE_PATTERN.lastIndex = 0;
    let match;
    while ((match = STRICT_REFERENCE_PATTERN.exec(line)) !== null) {
      if (isInsideRanges2(inlineCodeRanges, match.index)) {
        continue;
      }
      const value = (match[1] ?? match[2] ?? "").trim();
      const before = line[match.index - 1];
      const after = line[match.index + match[0].length];
      const macro = /\{\{\s*embed\s*$/i.exec(line.slice(0, match.index));
      const prefixIndex = macro ? match.index - macro[0].length : match.index;
      const prefixChar = prefixIndex > 0 ? line[prefixIndex - 1] : void 0;
      references.push({
        line: lineNumber,
        column: match.index,
        endColumn: match.index + match[0].length,
        value,
        wrapped: before === "(" || before === "\uFF08" || after === ")" || after === "\uFF09",
        // `prefixChar` 为 undefined 表示整行以引用开头，属于合法写法。
        tightPrefix: prefixChar !== void 0 && !/\s/.test(prefixChar)
      });
    }
  }
  return references;
}

// src/core/refAudit.ts
function buildOwnLineIndex(parsed) {
  const lines = /* @__PURE__ */ new Set();
  for (const block of parsed.blocks) {
    lines.add(block.startLine);
    for (const entry of locateOwnLines(parsed, block)) {
      lines.add(entry.line);
    }
  }
  return lines;
}
function buildDefinitionMap(parsed, index) {
  const map = /* @__PURE__ */ new Map();
  const addFile2 = (path11, file) => {
    for (const [uuid, blockIndexes] of file.blocksById) {
      const list = map.get(uuid) ?? [];
      for (const blockIndex of blockIndexes) {
        const block = file.blocks[blockIndex];
        if (!block) {
          continue;
        }
        const firstLine = file.lines[block.startLine] ?? "";
        list.push({
          path: path11,
          blockIndex,
          startLine: block.startLine,
          implicit: parseSourceBlockLine(firstLine) === null,
          fenceBlock: getOpeningFenceState(firstLine) !== null
        });
      }
      map.set(uuid, list);
    }
  };
  addFile2(parsed.path, parsed);
  for (const path11 of index.listFiles()) {
    if (path11 === parsed.path) {
      continue;
    }
    const file = index.getParsedFile(path11);
    if (file) {
      addFile2(path11, file);
    }
  }
  return map;
}
function auditReferences(parsed, index, options = {}) {
  const tabSize = options.tabSize ?? 4;
  const result = {
    errors: [],
    warnings: [],
    referenceCount: 0,
    idCount: parsed.blocksById.size,
    malformedCount: 0,
    ok: true
  };
  const definitions = buildDefinitionMap(parsed, index);
  const references = scanStrictReferences(parsed.lines, tabSize);
  const ownLines = buildOwnLineIndex(parsed);
  const filter = options.blockIds && options.blockIds.length > 0 ? new Set(
    options.blockIds.map((value) => toCanonicalUuid(value)).filter((value) => value !== null)
  ) : void 0;
  for (const reference of references) {
    if (reference.wrapped) {
      result.malformedCount++;
      result.errors.push({
        severity: "error",
        code: "malformed-reference",
        message: t(
          "Line {0} contains a malformed block reference `{1}`: it is wrapped in extra parentheses.",
          reference.line + 1,
          `((${reference.value}))`
        ),
        line: reference.line
      });
      continue;
    }
    const canonical = toCanonicalUuid(reference.value);
    if (!canonical) {
      result.malformedCount++;
      result.errors.push({
        severity: "error",
        code: "malformed-reference",
        message: t(
          "Line {0} contains a malformed block reference `(({1}))`; the value is not a standard UUID.",
          reference.line + 1,
          reference.value
        ),
        line: reference.line
      });
      continue;
    }
    result.referenceCount++;
    if (reference.tightPrefix) {
      result.warnings.push({
        severity: "warning",
        code: "reference-tight-prefix",
        message: t(
          "Line {0}: the block reference `(({1}))` is not preceded by whitespace. Tine / Logseq only recognize a reference at the start of a line or right after a space (`{{embed ...}}` included), so this one will not render. Insert a space before it.",
          reference.line + 1,
          canonical
        ),
        line: reference.line,
        uuid: canonical
      });
    }
    if (filter && !filter.has(canonical)) {
      continue;
    }
    if (!ownLines.has(reference.line)) {
      result.warnings.push({
        severity: "warning",
        code: "reference-outside-block",
        message: t(
          "Line {0} is a reference outside any block. Tine / Logseq only treat `- ...` lines as blocks, so this reference has no block context. Prefix the line with `- ` if it should be a block.",
          reference.line + 1
        ),
        line: reference.line,
        uuid: canonical
      });
    }
    const targets = definitions.get(canonical) ?? [];
    if (targets.length === 0) {
      result.errors.push({
        severity: "error",
        code: "dangling-reference",
        message: t(
          "Line {0} references `{1}`, but no block defines that UUID.",
          reference.line + 1,
          canonical
        ),
        line: reference.line,
        uuid: canonical
      });
      continue;
    }
    if (targets.length > 1) {
      const locations = targets.map((target2) => `${target2.path}:${target2.startLine + 1}`).join(", ");
      result.errors.push({
        severity: "error",
        code: "duplicate-uuid",
        message: t(
          "UUID `{0}` is defined in {1} places ({2}); the reference is ambiguous.",
          canonical,
          targets.length,
          locations
        ),
        line: reference.line,
        uuid: canonical
      });
      continue;
    }
    const target = targets[0];
    if (!target) {
      continue;
    }
    if (target.implicit) {
      result.errors.push({
        severity: "error",
        code: "implicit-block-reference",
        message: t(
          "UUID `{0}` points to a page-leading implicit block without a `- ` prefix ({1}:{2}); Logseq does not treat it as a normal block.",
          canonical,
          target.path,
          target.startLine + 1
        ),
        line: reference.line,
        path: target.path,
        uuid: canonical
      });
    }
    if (target.fenceBlock) {
      result.warnings.push({
        severity: "warning",
        code: "block-end-id",
        message: t(
          "UUID `{0}` points to a block whose first line is a code fence ({1}:{2}); its id:: sits at the block end and Logseq may not parse it.",
          canonical,
          target.path,
          target.startLine + 1
        ),
        line: reference.line,
        path: target.path,
        uuid: canonical
      });
    }
    if (uuidVersion(canonical) === 8) {
      result.warnings.push({
        severity: "warning",
        code: "runtime-v8-id",
        message: t(
          "UUID `{0}` has the v8 shape, which looks like a Tine runtime ID rather than a persistent ID.",
          canonical
        ),
        line: reference.line,
        uuid: canonical
      });
    }
  }
  auditBlockIds(parsed, result, tabSize);
  result.ok = result.errors.length === 0;
  return result;
}

// src/core/noteOutline.ts
function computeSectionRanges(parsed) {
  const ranges = /* @__PURE__ */ new Map();
  const blocks = parsed.blocks;
  const nextAtLevel = new Array(7).fill(-1);
  for (let index = blocks.length - 1; index >= 0; index--) {
    const block = blocks[index];
    if (!block) {
      continue;
    }
    const title = getBlockTitle(block.ownLines[0] ?? "");
    const level = headingLevelOf(title);
    if (level === 0) {
      continue;
    }
    let endLine = parsed.lines.length - 1;
    for (let inner = 1; inner <= level; inner++) {
      const boundary = nextAtLevel[inner];
      if (boundary !== void 0 && boundary >= 0) {
        const boundaryBlock = blocks[boundary];
        if (boundaryBlock && boundaryBlock.startLine - 1 < endLine) {
          endLine = boundaryBlock.startLine - 1;
        }
      }
    }
    if (endLine < block.endLine) {
      endLine = block.endLine;
    }
    ranges.set(index, endLine);
    nextAtLevel[level] = index;
  }
  return ranges;
}
function countReferencesInRange(parsed, startLine, endLine) {
  const references = parsed.references;
  let low = 0;
  let high = references.length;
  while (low < high) {
    const mid = low + high >>> 1;
    const hit = references[mid];
    if (hit !== void 0 && hit.line < startLine) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  let total = 0;
  const distinct = /* @__PURE__ */ new Set();
  for (let index = low; index < references.length; index++) {
    const hit = references[index];
    if (!hit || hit.line > endLine) {
      break;
    }
    total++;
    distinct.add(hit.uuid);
  }
  return { total, distinct: distinct.size };
}
function buildNoteOutline(parsed, options = {}) {
  const limit = Math.max(1, Math.min(options.limit ?? 200, 500));
  const includeDescendants = options.includeDescendants ?? true;
  const ranges = computeSectionRanges(parsed);
  const headings = [];
  for (let index = 0; index < parsed.blocks.length; index++) {
    const block = parsed.blocks[index];
    if (!block) {
      continue;
    }
    const level = headingLevelOf(getBlockTitle(block.ownLines[0] ?? ""));
    if (level > 0) {
      headings.push({ blockIndex: index, level });
    }
  }
  const entries = [];
  const pushEntry = (blockIndex, level, kind) => {
    const block = parsed.blocks[blockIndex];
    if (!block) {
      return;
    }
    const rawTitle = getBlockTitle(block.ownLines[0] ?? "");
    const title = level > 0 ? stripHeadingMarks(rawTitle) : rawTitle;
    const endLine = includeDescendants ? ranges.get(blockIndex) ?? block.endLine : block.endLine;
    const { total, distinct } = countReferencesInRange(parsed, block.startLine, endLine);
    entries.push({
      level,
      startLine: block.startLine,
      endLine,
      title: title.trim(),
      referenceCount: total,
      distinctReferenceCount: distinct,
      childCount: block.children.length,
      kind
    });
  };
  if (headings.length === 0) {
    if (options.fallbackToBlocks ?? true) {
      for (let index = 0; index < parsed.blocks.length; index++) {
        pushEntry(index, 0, "block");
      }
    }
    return entries.slice(0, limit);
  }
  const collapseThreshold = options.collapseThreshold ?? 40;
  const collapseLevel = options.collapseLevel ?? 2;
  const autoCollapse = headings.length > collapseThreshold;
  const effectiveMaxLevel = options.maxLevel ?? (autoCollapse ? collapseLevel : Number.POSITIVE_INFINITY);
  for (const heading of headings) {
    if (heading.level <= effectiveMaxLevel) {
      pushEntry(heading.blockIndex, heading.level, "heading");
    }
  }
  if (entries.length === 0 && options.maxLevel === void 0 && headings.length > 0) {
    const shallowest = Math.min(...headings.map((heading) => heading.level));
    for (const heading of headings) {
      if (heading.level === shallowest) {
        pushEntry(heading.blockIndex, heading.level, "heading");
      }
    }
  }
  return entries.slice(0, limit);
}
function outlineWasCollapsed(parsed, options = {}) {
  if (options.maxLevel !== void 0) {
    return false;
  }
  const collapseThreshold = options.collapseThreshold ?? 40;
  const collapseLevel = options.collapseLevel ?? 2;
  let total = 0;
  let deeperThanCollapse = 0;
  for (const block of parsed.blocks) {
    const level = headingLevelOf(getBlockTitle(block.ownLines[0] ?? ""));
    if (level === 0) {
      continue;
    }
    total++;
    if (level > collapseLevel) {
      deeperThanCollapse++;
    }
  }
  return total > collapseThreshold && deeperThanCollapse > 0;
}
function renderOutline(entries, options = {}) {
  const indent = options.indent ?? true;
  const lines = [];
  for (const entry of entries) {
    const range = `${entry.startLine + 1}\u2013${entry.endLine + 1}`;
    const prefix = indent && entry.level > 1 ? "  ".repeat(entry.level - 1) : "";
    const marks = entry.level > 0 ? "#".repeat(entry.level) + " " : "";
    let meta = "";
    if (entry.distinctReferenceCount > 0) {
      meta = entry.referenceCount === entry.distinctReferenceCount ? `  ${entry.referenceCount} \u5904\u5F15\u7528` : `  ${entry.referenceCount} \u5904\u5F15\u7528\uFF08${entry.distinctReferenceCount} \u4E2A\u4E0D\u540C\u5757\uFF09`;
    }
    lines.push(`${range.padStart(11)}  ${prefix}${marks}${entry.title}${meta}`);
  }
  return lines.join("\n");
}

// cli-query-commands.ts
function cmdIndex(contexts, skippedRoots) {
  if (contexts.length === 1) {
    const ctx = contexts[0];
    const payload2 = {
      note: ctx.note,
      root: ctx.root,
      cache: ctx.cachePath,
      files: Object.keys(ctx.index.files).length,
      ids: Object.keys(ctx.index.ids).length,
      refs: Object.keys(ctx.index.refs).length,
      indexKB: indexSizeKB(ctx.index),
      builtAt: new Date(ctx.index.builtAt).toISOString()
    };
    if (skippedRoots.length > 0) payload2.skippedRoots = skippedRoots;
    console.log(JSON.stringify(payload2, null, 2));
    return;
  }
  const graphs = contexts.map((ctx) => ({
    displayName: ctx.displayName,
    root: ctx.root,
    cache: ctx.cachePath,
    note: ctx.note,
    files: Object.keys(ctx.index.files).length,
    ids: Object.keys(ctx.index.ids).length,
    refs: Object.keys(ctx.index.refs).length,
    indexKB: indexSizeKB(ctx.index),
    builtAt: new Date(ctx.index.builtAt).toISOString()
  }));
  const payload = {
    graphsCount: graphs.length,
    totalFiles: graphs.reduce((sum, g) => sum + g.files, 0),
    totalIds: graphs.reduce((sum, g) => sum + g.ids, 0),
    totalRefs: graphs.reduce((sum, g) => sum + g.refs, 0),
    totalIndexKB: graphs.reduce((sum, g) => sum + g.indexKB, 0),
    graphs
  };
  if (skippedRoots.length > 0) payload.skippedRoots = skippedRoots;
  console.log(JSON.stringify(payload, null, 2));
}
function cmdStats(contexts, skippedRoots) {
  const statOf = (ctx) => ({
    displayName: ctx.displayName,
    note: ctx.note,
    root: ctx.root,
    cache: ctx.cachePath,
    files: Object.keys(ctx.index.files).length,
    blocksWithId: Object.keys(ctx.index.ids).length,
    referencedTargets: Object.keys(ctx.index.refs).length,
    referenceCount: Object.values(ctx.index.refs).reduce((n, list) => n + list.length, 0),
    duplicateIds: Object.values(ctx.index.ids).filter((list) => list.length > 1).length,
    // 使用 ownHas 而非 `in`，避免极端情况下撞上原型链属性名（如 constructor / toString）。
    danglingRefs: Object.keys(ctx.index.refs).filter((u) => !ownHas(ctx.index.ids, u)).length,
    indexKB: indexSizeKB(ctx.index),
    builtAt: new Date(ctx.index.builtAt).toISOString()
  });
  if (contexts.length === 1) {
    const s = statOf(contexts[0]);
    const payload2 = {
      note: s.note,
      root: s.root,
      cache: s.cache,
      files: s.files,
      blocksWithId: s.blocksWithId,
      referencedTargets: s.referencedTargets,
      referenceCount: s.referenceCount,
      duplicateIds: s.duplicateIds,
      danglingRefs: s.danglingRefs,
      indexKB: s.indexKB,
      builtAt: s.builtAt
    };
    if (skippedRoots.length > 0) payload2.skippedRoots = skippedRoots;
    console.log(JSON.stringify(payload2, null, 2));
    return;
  }
  const graphs = contexts.map(statOf);
  const payload = {
    graphsCount: graphs.length,
    totalFiles: graphs.reduce((sum, g) => sum + g.files, 0),
    totalBlocksWithId: graphs.reduce((sum, g) => sum + g.blocksWithId, 0),
    totalReferenceCount: graphs.reduce((sum, g) => sum + g.referenceCount, 0),
    totalDuplicateIds: graphs.reduce((sum, g) => sum + g.duplicateIds, 0),
    totalDanglingRefs: graphs.reduce((sum, g) => sum + g.danglingRefs, 0),
    totalIndexKB: graphs.reduce((sum, g) => sum + g.indexKB, 0),
    graphs
  };
  if (skippedRoots.length > 0) payload.skippedRoots = skippedRoots;
  console.log(JSON.stringify(payload, null, 2));
}
function formatBacklinkEntries(root, refs, headingPrefix) {
  const byFile = /* @__PURE__ */ new Map();
  for (const [rel, line] of refs) {
    const list = byFile.get(rel) ?? [];
    list.push(line);
    byFile.set(rel, list);
  }
  const out = [];
  for (const [rel, lines] of byFile) {
    out.push(`${headingPrefix} ${rel}\uFF08${lines.length} \u5904\uFF09`);
    let fileLines = [];
    let parsed;
    try {
      const content = fs7.readFileSync(path10.join(root, rel), "utf8");
      parsed = parseMarkdown(rel, content, { tabSize: 4 });
      fileLines = parsed.lines;
    } catch {
    }
    for (const line of lines.sort((a, b) => a - b)) {
      let pathSuffix = "";
      if (parsed) {
        let blockIdx = -1;
        let bestSpan = Number.POSITIVE_INFINITY;
        for (let i = 0; i < parsed.blocks.length; i++) {
          const b = parsed.blocks[i];
          if (line >= b.startLine && line <= b.endLine) {
            const span = b.endLine - b.startLine;
            if (span <= bestSpan) {
              bestSpan = span;
              blockIdx = i;
            }
          }
        }
        if (blockIdx >= 0) {
          const ancestor = buildBlockPath(parsed, blockIdx, { maxDepth: 3 });
          if (ancestor) pathSuffix = `\uFF08${ancestor}\uFF09`;
        }
      }
      const text = (fileLines[line] ?? "").trim().slice(0, 160);
      out.push(`- \u7B2C ${line + 1} \u884C${pathSuffix}${text ? `\uFF1A${text}` : ""}`);
    }
    out.push("");
  }
  return out;
}
function cmdBlockBacklinks(args, contexts) {
  const { positional, opts } = args;
  const uuid = normalizeUuidInput(positional[0] ?? "");
  if (!uuid) {
    throw new Error("\u7F3A\u5C11\u5757 UUID\uFF1A\u4F8B\u5982 blockBacklinks 66c73a56-ddda-44d2-80dd-009e44406fd4");
  }
  const scoped = resolveScopedContexts(contexts, str(opts.graph));
  if (opts.verbose) {
    for (const ctx of scoped) console.error(`[${ctx.displayName}] ${ctx.note}`);
  }
  if (contexts.length === 1 || scoped.length === 1) {
    const ctx = scoped[0];
    const refs = ownGet(ctx.index.refs, uuid) ?? [];
    if (refs.length === 0) {
      console.log(`\u6CA1\u6709\u627E\u5230\u5F15\u7528 ${uuid} \u7684\u5730\u65B9\u3002`);
      return;
    }
    const out2 = [`${uuid} \u88AB ${refs.length} \u5904\u5F15\u7528\uFF1A`, "", ...formatBacklinkEntries(ctx.root, refs, "##")];
    console.log(out2.join("\n"));
    return;
  }
  const active = scoped.map((ctx) => ({
    ctx,
    defs: ownGet(ctx.index.ids, uuid) ?? [],
    refs: ownGet(ctx.index.refs, uuid) ?? []
  })).filter((item) => item.defs.length > 0 || item.refs.length > 0);
  if (active.length === 0) {
    console.log(`\u5728\u5DF2\u52A0\u8F7D\u7684 ${scoped.length} \u4E2A\u56FE\u8C31\u4E2D\u90FD\u6CA1\u6709\u627E\u5230 ${uuid} \u7684\u5B9A\u4E49\u6216\u5F15\u7528\u3002`);
    return;
  }
  const totalRefs = active.reduce((sum, item) => sum + item.refs.length, 0);
  const out = [`${uuid} \u5728 ${active.length} \u4E2A\u56FE\u8C31\u4E2D\u6709\u5173\u8054\uFF08\u5171 ${totalRefs} \u5904\u5F15\u7528\uFF09\uFF1A`, ""];
  for (const { ctx, defs, refs } of active) {
    const defStatus = defs.length > 0 ? `\u6709\u5B9A\u4E49\uFF08${defs.join(", ")}\uFF09` : "\u65E0\u5B9A\u4E49\uFF08\u7591\u4F3C\u8DE8\u5E93\u6216\u60AC\u7A7A\u5F15\u7528\uFF09";
    out.push(`## [${ctx.displayName}] \u2014 ${defStatus}\uFF0C${refs.length} \u5904\u5F15\u7528`);
    if (refs.length > 0) {
      out.push(...formatBacklinkEntries(ctx.root, refs, "###"));
    } else {
      out.push("");
    }
  }
  console.log(out.join("\n"));
}
async function cmdBlockFind(args, contexts) {
  const { positional, opts } = args;
  const graphSelector = str(opts.graph);
  const query = str(opts.query) ?? positional[0] ?? "";
  const limit = parseLimit(opts.limit, 20, 200);
  const headingsOnly = !!opts.headings;
  const headingLevel = num(opts.level);
  const fileOpt = str(opts.file);
  const isMulti = contexts.length > 1;
  if (opts.outline) {
    if (!fileOpt) {
      throw new Error('\u76EE\u5F55\u6A21\u5F0F\u9700\u8981 --file\uFF1A\u4F8B\u5982 --file "pages/\u793A\u4F8B\u7B14\u8BB0.md" --outline');
    }
    const resolved = resolveCliFile(contexts, fileOpt, graphSelector, opts);
    const { ctx, rel, absPath, displayPath } = resolved;
    const outlineContent = fs7.readFileSync(absPath, "utf8");
    const outlineParsed = parseMarkdown(rel, outlineContent, { tabSize: 4 });
    const outlineDepth = num(opts["outline-depth"]);
    const outlineOptions = {
      limit: parseLimit(opts.limit, 200, 500),
      maxLevel: outlineDepth !== void 0 && outlineDepth >= 1 ? Math.min(Math.trunc(outlineDepth), 6) : void 0
    };
    const entries = buildNoteOutline(outlineParsed, outlineOptions);
    const collapsed = outlineWasCollapsed(outlineParsed, outlineOptions);
    if (entries.length === 0) {
      console.log("\u8BE5\u7B14\u8BB0\u6CA1\u6709\u6807\u9898\uFF0C\u4E5F\u6CA1\u6709\u53EF\u5217\u7684\u5757\u3002");
      return;
    }
    const head = [
      `${displayPath}\uFF1A${entries.length} \u6761\uFF0C${outlineParsed.lines.length} \u884C\uFF0C\u5171 ${outlineParsed.references.length} \u5904\u5757\u5F15\u7528\u3002`,
      "\u683C\u5F0F\uFF1A`\u8D77\u59CB\u884C\u2013\u7ED3\u675F\u884C  # \u5C42\u7EA7 \u6807\u9898  \u5F15\u7528\u6570`\u3002\u628A\u884C\u8303\u56F4\u4EA4\u7ED9 blockRef --file --start/--end \u5373\u53EF\u7CBE\u8BFB\u90A3\u4E00\u8282\u3002"
    ];
    if (collapsed) {
      head.push(
        '\u8BE5\u7B14\u8BB0\u6807\u9898\u8F83\u591A\uFF0C\u53EA\u5217\u5230\u524D\u51E0\u7EA7\u3002\u8981\u770B\u66F4\u6DF1\u7684\u5C42\u7EA7\uFF0C\u52A0 --outline-depth 3\uFF08\u6216 4\uFF09\uFF1B\u82E5\u6309\u5177\u4F53\u5C0F\u8282\u540D\u627E\u6DF1\u5C42\u6B63\u6587\uFF0C\u4E5F\u53EF\u987A\u624B\u8C03\u4E00\u6B21 blockFind --file ... --query "\u5C0F\u8282\u540D"\u3002'
      );
    }
    if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);
    console.log(head.join("\n") + "\n\n" + renderOutline(entries));
    return;
  }
  if (fileOpt) {
    const resolved = resolveCliFile(contexts, fileOpt, graphSelector, opts);
    const { ctx, rel } = resolved;
    if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);
    const graph = loadPartial(ctx.root, ctx.index, [rel], 0);
    const hits = searchBlocks(graph, {
      query,
      filePath: rel,
      headingsOnly,
      headingLevel,
      limit
    });
    if (hits.length === 0) {
      console.log("\u6CA1\u6709\u5339\u914D\u7684\u5757\u3002");
      return;
    }
    hits.forEach((h, i) => {
      const id = h.uuid ? `id: ${h.uuid}` : h.invalidId ? `\u975E\u6CD5 id: ${h.invalidId}` : "no id";
      const where = h.pathText ? `  \u2039 ${h.pathText}` : "";
      const prefix = isMulti ? `[${ctx.displayName}] ` : "";
      console.log(`${i + 1}. ${prefix}${h.path}:${h.startLine + 1}  ${h.title}  [${id}]${where}`);
    });
    return;
  }
  if (query.trim().length === 0) {
    throw new Error("\u5168\u5E93\u641C\u7D22\u9700\u8981 --query\uFF1B\u53EA\u5217\u67D0\u7BC7\u7B14\u8BB0\u7684\u5927\u7EB2\u8BF7\u52A0 --file");
  }
  const scoped = resolveScopedContexts(contexts, graphSelector);
  if (opts.verbose) {
    for (const ctx of scoped) console.error(`[${ctx.displayName}] ${ctx.note}`);
  }
  const merged = [];
  for (const ctx of scoped) {
    const graph = await loadFull(ctx.root, ctx.excludeRoots);
    const hits = searchBlocks(graph, { query, headingsOnly, headingLevel, limit });
    for (const hit of hits) {
      merged.push({ graphName: ctx.displayName, hit });
    }
  }
  if (merged.length === 0) {
    console.log("\u6CA1\u6709\u5339\u914D\u7684\u5757\u3002");
    return;
  }
  merged.sort(
    (a, b) => b.hit.score - a.hit.score || a.graphName.localeCompare(b.graphName) || a.hit.path.localeCompare(b.hit.path) || a.hit.startLine - b.hit.startLine
  );
  merged.slice(0, limit).forEach(({ graphName, hit: h }, i) => {
    const id = h.uuid ? `id: ${h.uuid}` : h.invalidId ? `\u975E\u6CD5 id: ${h.invalidId}` : "no id";
    const where = h.pathText ? `  \u2039 ${h.pathText}` : "";
    const prefix = isMulti ? `[${graphName}] ` : "";
    console.log(`${i + 1}. ${prefix}${h.path}:${h.startLine + 1}  ${h.title}  [${id}]${where}`);
  });
}
async function cmdBlockCheck(args, contexts) {
  const { positional, opts } = args;
  const resolved = resolveCliFile(contexts, positional[0] ?? "", str(opts.graph), opts);
  const { ctx, rel } = resolved;
  const graph = await loadFull(ctx.root, ctx.excludeRoots);
  const parsed = graph.getParsedFile(rel);
  if (!parsed) throw new Error(`\u672A\u627E\u5230\u6587\u4EF6: ${rel}`);
  const audit = auditReferences(parsed, graph, {});
  if (opts.verbose) console.error(`[${ctx.displayName}] ${ctx.note}`);
  const payload = { file: rel, ...audit };
  if (contexts.length > 1) {
    payload.graphName = ctx.displayName;
    payload.graphRoot = ctx.root;
    const excludeOwner = /* @__PURE__ */ new Set([ctx.canonicalKey]);
    const crossGraphHints = [];
    for (const issue of audit.errors) {
      if (issue.code !== "dangling-reference" || !issue.uuid || issue.line === void 0) continue;
      const foundInGraphs = findUuidInOtherGraphs(contexts, excludeOwner, issue.uuid);
      if (foundInGraphs.length > 0) {
        crossGraphHints.push({
          uuid: issue.uuid,
          lineNumber: issue.line + 1,
          foundInGraphs
        });
      }
    }
    if (crossGraphHints.length > 0) {
      payload.crossGraphHints = crossGraphHints;
    }
  }
  console.log(JSON.stringify(payload, null, 2));
}
function cmdBlockNewId(args, contexts) {
  const count = parseLimit(args.opts.count, 1, 20);
  const generated = /* @__PURE__ */ new Set();
  const isTaken = (u) => {
    if (generated.has(u)) return true;
    return contexts.some((ctx) => !!ownGet(ctx.index.ids, u));
  };
  const out = [];
  for (let i = 0; i < count; i++) {
    const uuid = generateBlockUuid({ isTaken });
    generated.add(uuid);
    out.push(
      [
        `uuid: ${uuid}`,
        `id \u884C: ${formatIdPropertyLine(uuid, "  ")}`,
        `\u884C\u5185\u5F15\u7528: ${formatBlockRef(uuid)}`,
        `\u5D4C\u5165\u5F15\u7528: ${formatBlockRef(uuid, "embed")}`
      ].join("\n")
    );
  }
  console.log(out.join("\n\n"));
}

// cli.ts
var BOOLEAN_FLAGS = /* @__PURE__ */ new Set([
  "summary",
  "headings",
  "outline",
  "compact",
  "fresh",
  "rebuild",
  "verbose",
  "help",
  "issues",
  "include-issues",
  "include-children",
  "no-content",
  "include-content"
]);
var VALUE_FLAGS = /* @__PURE__ */ new Set([
  "root",
  "roots",
  "graph",
  "cache",
  "ttl",
  "file",
  "start",
  "end",
  "depth",
  "max",
  "query",
  "limit",
  "level",
  "outline-depth",
  "count",
  "tags",
  "tag-mode",
  "related-to",
  "in-moc",
  "moc-depth",
  "max-moc-depth"
]);
var NON_EMPTY_VALUE_FLAGS = /* @__PURE__ */ new Set([
  "root",
  "roots",
  "graph",
  "tags",
  "tag-mode",
  "related-to",
  "in-moc"
]);
var UNKNOWN_FLAG_HINTS = {
  graphroot: "--graph <\u540D\u79F0\u6216\u8DEF\u5F84>",
  inmoc: "--in-moc <\u76EE\u5F55\u9875>",
  relatedto: "--related-to <\u7B14\u8BB0\u6216\u6982\u5FF5>",
  tagmode: "--tag-mode <all|any>",
  includechildren: "--include-children",
  includeissues: "--issues",
  maxmocdepth: "--moc-depth <N>",
  includecontent: "--no-content\uFF08\u6216 --include-content=false\uFF09",
  tag: "--tags <\u6807\u7B7E>"
};
function parseArgs(argv) {
  const [cmd = "help", ...rest] = argv;
  const positional = [];
  const opts = {};
  const roots = [];
  const rootsList = [];
  const tags = [];
  let explicitRootFlag = false;
  let stopFlags = false;
  const recordValue = (key, value) => {
    if (key === "root") {
      roots.push(value);
      explicitRootFlag = true;
    } else if (key === "roots") {
      rootsList.push(value);
      explicitRootFlag = true;
    } else if (key === "tags") {
      tags.push(value);
    } else {
      opts[key] = value;
    }
  };
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (stopFlags) {
      positional.push(token);
      continue;
    }
    if (token === "--") {
      stopFlags = true;
      continue;
    }
    if (!token.startsWith("--")) {
      positional.push(token);
      continue;
    }
    const eqIndex = token.indexOf("=");
    const key = eqIndex >= 0 ? token.slice(2, eqIndex) : token.slice(2);
    const hasInlineValue = eqIndex >= 0;
    const inlineValue = hasInlineValue ? token.slice(eqIndex + 1) : "";
    if (BOOLEAN_FLAGS.has(key)) {
      if (hasInlineValue) {
        if (inlineValue === "true") opts[key] = true;
        else if (inlineValue === "false") opts[key] = false;
        else throw new Error(`\u5E03\u5C14\u53C2\u6570 --${key} \u4E0D\u63A5\u53D7\u503C\uFF1A${inlineValue}`);
      } else {
        opts[key] = true;
      }
      continue;
    }
    if (!VALUE_FLAGS.has(key)) {
      const hint = UNKNOWN_FLAG_HINTS[key.toLowerCase()];
      if (hint) {
        throw new Error(`\u672A\u77E5\u53C2\u6570 --${key}\uFF1BCLI \u8BF7\u6539\u7528 ${hint}`);
      }
      throw new Error(`\u672A\u77E5\u53C2\u6570 --${key}\uFF08\u7528 bri help \u67E5\u770B\u652F\u6301\u7684\u53C2\u6570\uFF09`);
    }
    if (hasInlineValue) {
      if (inlineValue.length === 0 && NON_EMPTY_VALUE_FLAGS.has(key)) {
        throw new Error(`\u53C2\u6570 --${key} \u7F3A\u5C11\u503C`);
      }
      recordValue(key, inlineValue);
      continue;
    }
    const next = rest[i + 1];
    if (next === void 0 || next.startsWith("--")) {
      throw new Error(`\u53C2\u6570 --${key} \u7F3A\u5C11\u503C`);
    }
    recordValue(key, next);
    i++;
  }
  return { cmd, positional, opts, roots, rootsList, explicitRootFlag, tags };
}
function printHelp() {
  console.log(`bri \u2014 \u5757\u5F15\u7528\u89E3\u8BFB\u4E0E\u8DE8\u7B14\u8BB0\u68C0\u7D22\u5DE5\u5177\uFF08Tine / Logseq\uFF0C\u652F\u6301\u591A\u56FE\u8C31\uFF09

\u7528\u6CD5:
  bri <\u547D\u4EE4> [\u53C2\u6570] --root <\u7B14\u8BB0\u5E93\u6839\u76EE\u5F55> [--root <\u53E6\u4E00\u5E93>] [--graph <\u540D\u79F0\u6216\u8DEF\u5F84>] [--fresh]

\u547D\u4EE4:
  index                       \u91CD\u5EFA\u7D22\u5F15\uFF08\u591A\u56FE\u8C31\u8F93\u51FA\u6C47\u603B\u4E0E\u660E\u7EC6\uFF09
  stats                       \u7D22\u5F15\u4E0E\u7B14\u8BB0\u5E93\u7EDF\u8BA1
  tagList [--issues]          \u5217\u51FA\u53D7\u63A7\u6807\u7B7E\u5927\u7EB2\u4E0E\u5DF2\u767B\u8BB0\u76EE\u5F55\u9875\u5927\u7EB2\uFF08--issues \u4F53\u68C0\uFF0C--limit N --max N\uFF09
  noteFind [\u68C0\u7D22\u53C2\u6570]         \u8DE8\u7B14\u8BB0\u68C0\u7D22\uFF08\u76EE\u5F55\u9AA8\u67B6\u3001\u6807\u7B7E\u6811\u30016 \u4FE1\u53F7\u5173\u8054\u3001\u6982\u5FF5\u6865\u6881\uFF09
                              --query "\u8BCD1 \u8BCD2"  \u7A7A\u683C\u5206\u9694\u77ED\u8BCD\uFF0C\u4E25\u683C AND + \u5171\u73B0\u6392\u5E8F
                              --tags "A,B"       \u524D\u8A00\u533A tags::\uFF08\u53EF\u91CD\u590D\uFF1B\u4E0D\u62C6\u4E2D\u6587\u987F\u53F7\u300C\u3001\u300D\uFF09
                              --tag-mode all|any \u6807\u7B7E\u5339\u914D\u6A21\u5F0F\uFF08\u9ED8\u8BA4 all\uFF09
                              --include-children \u6309 tag-tree.md \u5C55\u5F00\u5B50\u5B59\u6807\u7B7E
                              --in-moc <\u76EE\u5F55\u9875>  \u770B\u9AA8\u67B6\uFF0C\u6216\u53E0\u52A0 --query/--tags \u7A7F\u900F\u641C\u7D22
                              --moc-depth N      \u76EE\u5F55\u9012\u5F52\u6DF1\u5EA6\uFF081\u20135\uFF0C\u9ED8\u8BA4 3\uFF09
                              --related-to <\u76EE\u6807> \u4E92\u94FE/\u5757\u5F15\u7528/\u5144\u5F1F/\u5171\u4EAB\u6807\u7B7E/\u6982\u5FF5\u6865\u6881
                              --no-content       \u5173\u95ED\u6B63\u6587\u5339\u914D\uFF0C\u4EC5\u641C\u6807\u9898/\u6807\u7B7E/\u76EE\u5F55\u7ED3\u6784
                              --limit N --max N  \u6761\u6570\uFF081\u201350\uFF0C\u9ED8\u8BA4 20\uFF09\u4E0E\u5B57\u7B26\u9884\u7B97\uFF08\u9ED8\u8BA4 20000\uFF09
  blockRef <uuid...>          \u6309 UUID \u8BFB\u5757\u53CA\u5168\u90E8\u5B50\u5757\uFF08--compact --depth N --max N\uFF09
  blockRef --file X --start N --end M
                              \u6309\u884C\u8BFB\u4E00\u8282\uFF08\u8303\u56F4\u5185\u5F15\u7528\u5C31\u5730\u5C55\u5F00\uFF0C--end \u7701\u7565\u5219\u8BFB\u5230\u672B\u5C3E\uFF09
  blockNote <\u6587\u4EF6>            \u6574\u7BC7\u5C55\u5F00\u5757\u5F15\u7528\uFF08--max N\uFF09
  blockNote <\u6587\u4EF6> --summary  \u5F15\u7528\u89C4\u6A21\u6458\u8981\uFF08\u4E0D\u5C55\u5F00\uFF0C\u901A\u5E38\u8FDC\u4F4E\u4E8E\u8F93\u51FA\u4E0A\u9650\uFF09
  blockBacklinks <uuid>       \u67E5\u8C01\u5F15\u7528\u4E86\u8FD9\u4E2A\u5757\uFF08\u591A\u56FE\u8C31\u5217\u51FA\u6709\u5B9A\u4E49\u6216\u6709\u5F15\u7528\u7684\u56FE\u8C31\uFF09
  blockFind --query X         \u641C\u5757\uFF08--file P --limit N\uFF1B\u591A\u5E93\u5EFA\u8BAE\u52A0 --graph \u9650\u5B9A\uFF09
  blockFind --file X --outline
                              \u7B14\u8BB0\u76EE\u5F55\uFF08\u884C\u8303\u56F4 + \u5F15\u7528\u6570\uFF0C--outline-depth N\uFF09
  blockFind --file X --headings --level N
                              \u6807\u9898\u6E05\u5355\uFF08\u53EA\u8981\u7B2C N \u7EA7\uFF09
  blockCheck <\u6587\u4EF6>           \u5BA1\u8BA1 id:: \u4E0E\u5F15\u7528\uFF08\u591A\u56FE\u8C31\u9644\u5E26\u8DE8\u5E93\u63D0\u793A\uFF09
  blockNewId [--count N]      \u751F\u6210\u65B0\u7684\u5757 ID \u4E0E\u5F15\u7528\u6587\u672C\uFF08\u8DE8\u5168\u90E8\u56FE\u8C31\u4E0E\u540C\u6279\u67E5\u91CD\uFF09

\u5C42\u7EA7\u53C2\u6570\uFF08\u8BED\u4E49\u76F8\u53CD\uFF0C\u4E0D\u8981\u6DF7\u7528\uFF09:
  --level N           \u914D --headings\uFF1A**\u53EA\u8981**\u7B2C N \u7EA7\uFF08\u7CBE\u786E\u5339\u914D\uFF09
  --outline-depth N   \u914D --outline\uFF1A**\u5217\u5230**\u7B2C N \u7EA7\uFF08\u4E0A\u9650\u5339\u914D\uFF09

\u591A\u56FE\u8C31\u4E0E\u901A\u7528\u53C2\u6570:
  --root <\u76EE\u5F55>   \u7B14\u8BB0\u5E93\u6839\u76EE\u5F55\uFF0C\u53EF\u91CD\u590D\u4F20\u5165\uFF08\u5982 --root /a --root /b\uFF09\uFF1B
                  \u542B\u9017\u53F7\u6216\u5206\u53F7\u7684\u76EE\u5F55\u540D\u8BF7\u52A1\u5FC5\u7528\u91CD\u590D --root\uFF0C\u4E0D\u8981\u7528 --roots
  --roots <\u5217\u8868>  \u9017\u53F7 / \u5206\u53F7 / \u6362\u884C\u5206\u9694\u7684\u591A\u4E2A\u6839\u76EE\u5F55\uFF08\u6216\u73AF\u5883\u53D8\u91CF BRI_ROOTS\uFF09
  --graph <\u9009\u62E9>  \u9650\u5B9A\u6216\u6D88\u6B67\u5355\u4E2A\u56FE\u8C31\uFF08\u63A5\u53D7\u6839\u8DEF\u5F84\u3001\u552F\u4E00\u5C55\u793A\u540D\u6216\u552F\u4E00\u76EE\u5F55\u540D\uFF09
  --cache <\u6587\u4EF6>  \u5355\u56FE\u8C31\u76F4\u63A5\u8BFB\u5199\u8BE5\u6587\u4EF6\uFF1B\u591A\u56FE\u8C31\u6D3E\u751F <name>-<hash>.json\uFF1B
                  \u9ED8\u8BA4\u6309\u56FE\u8C31\u72EC\u7ACB\u5B58\u653E\u5728 ~/.cache/bri/graphs/<hash>.json
  --ttl <\u79D2>      \u7D22\u5F15\u7F13\u5B58\u6709\u6548\u671F\uFF0C\u9ED8\u8BA4 30 \u79D2
  --fresh         \u5F3A\u5236\u6821\u9A8C\u7D22\u5F15\uFF08\u8DF3\u8FC7 TTL\uFF09
  --verbose       \u5728 stderr \u8F93\u51FA\u7D22\u5F15\u547D\u4E2D / \u6821\u9A8C\u4FE1\u606F
`);
}
async function main() {
  installCliTranslator();
  const args = parseArgs(process.argv.slice(2));
  const { cmd, opts } = args;
  if (cmd === "help" || cmd === "--help" || cmd === "-h" || opts.help) {
    printHelp();
    return;
  }
  const { roots, skippedRoots, warnings } = resolveCliGraphRoots(args);
  for (const s of skippedRoots) {
    console.error(`\u8B66\u544A\uFF1A\u5DF2\u8DF3\u8FC7\u5931\u6548\u6839\u76EE\u5F55\u300C${s.root}\u300D\uFF08${s.reason}\uFF09`);
  }
  for (const w of warnings) {
    console.error(w);
  }
  if (cmd === "tagList" || cmd === "noteFind") {
    const targets = createNoteGraphTargets(roots);
    if (cmd === "tagList") {
      await cmdTagList(args, targets);
    } else {
      await cmdNoteFind(args, targets);
    }
    return;
  }
  const loadOpts = cmd === "index" ? { ...opts, rebuild: true, fresh: true } : opts;
  const contexts = loadGraphContexts(roots, loadOpts, str(opts.cache));
  switch (cmd) {
    case "index":
      cmdIndex(contexts, skippedRoots);
      return;
    case "stats":
      cmdStats(contexts, skippedRoots);
      return;
    case "blockRef":
      cmdBlockRef(args, contexts);
      return;
    case "blockNote":
      cmdBlockNote(args, contexts);
      return;
    case "blockBacklinks":
      cmdBlockBacklinks(args, contexts);
      return;
    case "blockFind":
      await cmdBlockFind(args, contexts);
      return;
    case "blockCheck":
      await cmdBlockCheck(args, contexts);
      return;
    case "blockNewId":
      cmdBlockNewId(args, contexts);
      return;
    default:
      throw new Error(`\u672A\u77E5\u547D\u4EE4\uFF1A${cmd}\uFF08\u7528 bri help \u67E5\u770B\uFF09`);
  }
}
if (typeof require !== "undefined" && require.main === module) {
  main().catch((err) => {
    console.error(`\u9519\u8BEF\uFF1A${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  installCliTranslator,
  parseArgs
});
