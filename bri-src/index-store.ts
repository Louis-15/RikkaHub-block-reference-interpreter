/**
 * 索引文件：UUID → 文件、UUID → 引用位置、文件指纹。
 *
 * 只存「位置」，不存「内容」。索引过期最坏只是多扫一次文件，
 * 永远不会把旧内容当成新内容返回。
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { parseMarkdown } from './src/core/blockParser';
import { normalizeGraphKey } from './src/core/multiGraph';

export const INDEX_VERSION = 2;

export interface FileContribution {
	ids: string[];
	refs: string[];
}

export interface IndexFile {
	version: number;
	builtAt: number;
	root: string;
	/** 经 realpath + normalizeGraphKey 归一化的归属键（可选，兼容旧 v2 缓存） */
	canonicalRoot?: string;
	files: Record<string, [number, number]>;
	/** uuid → 定义它的文件（重复定义时会有多个） */
	ids: Record<string, string[]>;
	/** uuid → 引用它的位置 [文件, 行号] */
	refs: Record<string, Array<[string, number]>>;
	/** 每个文件贡献了哪些 id 和 ref，增量更新时用于精确移除 */
	byFile: Record<string, FileContribution>;
}

export interface WalkEntry {
	abs: string;
	rel: string;
}

export interface WalkOptions {
	/**
	 * 需要跳过的子目录根路径（主要用于嵌套图谱防护：
	 * 当父目录没有 pages/journals 而触发回退全盘扫描时，跳过作为独立图谱加载的子目录）。
	 */
	excludeRoots?: readonly string[];
}

const SKIP_DIRS = new Set([
	'logseq',
	'assets',
	'outline-assistant',
	'dist',
	'node_modules',
	'.git',
	'.obsidian',
	'.recycle',
	'.tine-trash',
	'bak',
]);

/**
 * 笔记正文所在的目录名（大小写不敏感）。
 *
 * Tine / Logseq 的正文分布在 pages/（常规笔记）与 journals/（日记）两处，
 * 后者同样有块、同样可以被 `((uuid))` 引用，漏掉会导致日记里的块「找不到」。
 */
export const NOTE_DIR_NAMES = ['pages', 'journals'];

/** 判断值是否为非 null 且非数组的普通对象（用于缓存损坏校验）。 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 安全读取字典属性，防止误传 `toString` / `constructor` / `__proto__` 命中原型链。 */
export function ownGet<T>(record: Record<string, T>, key: string): T | undefined {
	return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** 判断字典是否包含指定自有键。 */
export function ownHas(record: Record<string, unknown>, key: string): boolean {
	return Object.hasOwn(record, key);
}

/**
 * 计算路径的规范化 realpath：
 * - 先尝试 `fs.realpathSync` 消除 Android `/sdcard` 与 `/storage/emulated/0`、软链接/junction 等别名差异；
 * - 若路径尚不存在，则尝试对最近的已存在父目录做 `realpath`，再拼回剩余路径；
 * - 全部失败时回退 `path.resolve`。
 */
export function resolveCanonicalPath(target: string): string {
	const resolved = path.resolve(target);
	try {
		return fs.realpathSync(resolved);
	} catch {
		// 文件或末端目录尚不存在时，逐级向上找可 realpath 的父目录。
		const missingParts: string[] = [];
		let current = resolved;
		while (true) {
			const parent = path.dirname(current);
			if (parent === current) {
				return resolved;
			}
			missingParts.unshift(path.basename(current));
			current = parent;
			try {
				const realParent = fs.realpathSync(current);
				return path.join(realParent, ...missingParts);
			} catch {
				/* 继续向上回溯 */
			}
		}
	}
}

/** 计算图谱根目录的规范化去重与归属 key。 */
export function canonicalRootKey(root: string): string {
	return normalizeGraphKey(resolveCanonicalPath(root));
}

/** 取规范化图谱 key 的 sha256 前 12 位，用作独立缓存文件名。 */
export function hashGraphKey(key: string): string {
	return crypto.createHash('sha256').update(key).digest('hex').slice(0, 12);
}

/** 取默认缓存根目录；`os.homedir()` 在极端沙箱下异常或为空时回退 `os.tmpdir()`。 */
export function defaultCacheDir(): string {
	let home = '';
	try {
		home = os.homedir();
	} catch {
		home = '';
	}
	const base = home && home.trim().length > 0 ? home : os.tmpdir();
	return path.join(base, '.cache', 'bri');
}

/**
 * 只索引笔记正文目录。
 *
 * 传进来的 root 可能是笔记库根（含 pages/、journals/、assets/、logseq/），也可能直接是 pages/。
 * 前者只扫 pages/ 与 journals/，assets 里的插图和 logseq 里的回收站都不进索引；
 * 两者都不存在时退回扫 root 本身（仍按 SKIP_DIRS 与隐藏目录过滤），便于适配非标准布局。
 *
 * 注意：readdirSync 的 Dirent 对符号链接目录返回 `isDirectory() === false`，
 * 这里刻意不跟随符号链接子目录，避免笔记库内循环软链导致无限递归。
 */
export function walkMarkdown(root: string, options: WalkOptions = {}): WalkEntry[] {
	const out: WalkEntry[] = [];
	const rootKey = canonicalRootKey(root);
	const excludedKeys = new Set<string>();
	for (const ex of options.excludeRoots ?? []) {
		const exKey = canonicalRootKey(ex);
		// 仅排除严格位于当前 root 之下的子目录，防止把自身排掉。
		if (exKey !== rootKey) {
			excludedKeys.add(exKey);
		}
	}

	const isExcludedDir = (absDir: string): boolean => {
		if (excludedKeys.size === 0) return false;
		return excludedKeys.has(canonicalRootKey(absDir));
	};

	const visit = (abs: string, rel: string): void => {
		let items: fs.Dirent[];
		try {
			items = fs.readdirSync(abs, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of items) {
			if (e.name.startsWith('.')) continue;
			const a = path.join(abs, e.name);
			const r = rel ? `${rel}/${e.name}` : e.name;
			if (e.isDirectory()) {
				// SKIP_DIRS 统一转小写比对，兼容大写 `Logseq/`、`Assets/`。
				if (SKIP_DIRS.has(e.name.toLowerCase())) continue;
				if (isExcludedDir(a)) continue;
				visit(a, r);
			} else if (e.name.toLowerCase().endsWith('.md')) {
				out.push({ abs: a, rel: r });
			}
		}
	};

	let rootItems: fs.Dirent[];
	try {
		rootItems = fs.readdirSync(root, { withFileTypes: true });
	} catch {
		return out;
	}
	const noteDirs: string[] = [];
	for (const e of rootItems) {
		if (!e.isDirectory() || e.name.startsWith('.')) continue;
		if (NOTE_DIR_NAMES.includes(e.name.toLowerCase())) noteDirs.push(e.name);
	}
	if (noteDirs.length > 0) {
		for (const name of noteDirs) {
			const dirAbs = path.join(root, name);
			if (!isExcludedDir(dirAbs)) {
				visit(dirAbs, name);
			}
		}
		return out;
	}
	visit(root, '');
	return out;
}

function emptyIndex(root: string, canonicalRoot: string): IndexFile {
	return {
		version: INDEX_VERSION,
		builtAt: 0,
		root,
		canonicalRoot,
		files: {},
		ids: {},
		refs: {},
		byFile: {},
	};
}

function addFile(index: IndexFile, entry: WalkEntry): void {
	let content: string;
	try {
		content = fs.readFileSync(entry.abs, 'utf8');
	} catch {
		return;
	}
	const parsed = parseMarkdown(entry.rel, content, { tabSize: 4 });

	const ids: string[] = [];
	for (const uuid of parsed.blocksById.keys()) {
		ids.push(uuid);
		const list = ownGet(index.ids, uuid);
		if (list) {
			if (!list.includes(entry.rel)) list.push(entry.rel);
		} else {
			index.ids[uuid] = [entry.rel];
		}
	}

	const refs: string[] = [];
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

function removeFileEntries(index: IndexFile, rel: string): void {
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

export interface RefreshResult {
	index: IndexFile;
	/** 参与 stat 的文件数 */
	checked: number;
	/** 新增 + 变更 + 删除的文件数 */
	changed: number;
	/** 是否全量重建 */
	rebuilt: boolean;
	elapsedMs: number;
}

/**
 * 刷新索引。
 *
 * - TTL 内且 canonicalRoot 未变：直接返回，不碰磁盘
 * - 否则 stat 全库，只重解析变更的文件
 * - 索引缺失 / 版本不符 / canonicalRoot 变了：全量重建
 */
export function refreshIndex(
	root: string,
	prev: IndexFile | null,
	options: { ttlMs?: number; force?: boolean; excludeRoots?: readonly string[] } = {},
): RefreshResult {
	const startedAt = Date.now();
	const ttlMs = options.ttlMs ?? 30_000;
	const force = options.force ?? false;
	const rootKey = canonicalRootKey(root);
	const prevKey =
		prev && prev.version === INDEX_VERSION
			? prev.canonicalRoot ?? canonicalRootKey(prev.root)
			: undefined;
	const sameRoot = prevKey === rootKey;

	if (!force && prev && prev.version === INDEX_VERSION && sameRoot && Date.now() - prev.builtAt < ttlMs) {
		return { index: prev, checked: 0, changed: 0, rebuilt: false, elapsedMs: 0 };
	}

	const entries = walkMarkdown(root, { excludeRoots: options.excludeRoots });

	const current: Record<string, [number, number]> = {};
	for (const e of entries) {
		try {
			const st = fs.statSync(e.abs);
			current[e.rel] = [Math.floor(st.mtimeMs), st.size];
		} catch {
			/* 读不到就当作不存在 */
		}
	}

	if (!prev || prev.version !== INDEX_VERSION || !sameRoot) {
		const index = emptyIndex(root, rootKey);
		for (const e of entries) addFile(index, e);
		index.files = current;
		index.builtAt = Date.now();
		return {
			index,
			checked: entries.length,
			changed: entries.length,
			rebuilt: true,
			elapsedMs: Date.now() - startedAt,
		};
	}

	const index = prev;
	// 升级旧缓存：补齐 canonicalRoot 并同步为当前传入的可读 root。
	index.root = root;
	index.canonicalRoot = rootKey;
	let changed = 0;

	for (const rel of Object.keys(index.files)) {
		if (!ownHas(current, rel)) {
			removeFileEntries(index, rel);
			delete index.files[rel];
			changed++;
		}
	}

	for (const e of entries) {
		const old = ownGet(index.files, e.rel);
		const cur = ownGet(current, e.rel);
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

/** 读取并完整校验缓存文件；任何损坏、缺字段或类型错误一律返回 null 以触发重建。 */
export function readIndex(cachePath: string): IndexFile | null {
	try {
		const data: unknown = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
		if (!isPlainObject(data)) return null;
		if (data.version !== INDEX_VERSION || typeof data.root !== 'string') return null;
		if (!Number.isFinite(data.builtAt)) return null;
		if (
			!isPlainObject(data.files) ||
			!isPlainObject(data.ids) ||
			!isPlainObject(data.refs) ||
			!isPlainObject(data.byFile)
		) {
			return null;
		}
		if (data.canonicalRoot !== undefined && typeof data.canonicalRoot !== 'string') {
			return null;
		}
		return data as unknown as IndexFile;
	} catch {
		return null;
	}
}

/** 若显式缓存路径已存在且是目录，直接抛出明确错误，避免写入时报晦涩的 EISDIR。 */
export function assertCachePathWritable(cachePath: string): void {
	try {
		if (fs.statSync(cachePath).isDirectory()) {
			throw new Error(`--cache 路径指向目录而非文件：${cachePath}（请传入 .json 文件路径）`);
		}
	} catch (err) {
		// 只有确认是目录时抛错；文件不存在（ENOENT）属于正常情况。
		if (err instanceof Error && err.message.startsWith('--cache 路径指向目录')) {
			throw err;
		}
	}
}

/** 原子写入索引缓存；写入或重命名失败时顺手清理 `.tmp.<pid>` 残留文件。 */
export function writeIndex(cachePath: string, index: IndexFile): void {
	const tmp = `${cachePath}.tmp.${process.pid}`;
	try {
		fs.mkdirSync(path.dirname(cachePath), { recursive: true });
		fs.writeFileSync(tmp, JSON.stringify(index));
		fs.renameSync(tmp, cachePath);
	} catch {
		try {
			fs.rmSync(tmp, { force: true });
		} catch {
			/* 清理临时文件失败不影响查询 */
		}
	}
}

export function indexSizeKB(index: IndexFile): number {
	return +(Buffer.byteLength(JSON.stringify(index)) / 1024).toFixed(0);
}
