/**
 * CLI 侧读取图谱配置目录 `<graphRoot>/outline-assistant/` 下的 `tag-tree.md` 与 `moc-tree.md`。
 *
 * 与桌面端的差异：
 * - 无状态 CLI 直接读取磁盘文件，无编辑器内存态未保存文档；
 * - 读取前执行 `isFile()` 校验，避免同名目录误报 EISDIR；
 * - 读取 UTF-8 时剥除可选 BOM（`\uFEFF`），防止首行匹配失效；
 * - 两个文件均为可选：缺失或非普通文件时静默返回 `undefined` 降级，不中断查询；
 * - 解析选项严格对齐 VS Code `v0.6.2` 与 Antigravity `v0.6.2`。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { ASSISTANT_DIR_NAME } from './src/core/noteSignals';
import { parseOutlineListTree, type OutlineListTree } from './src/core/outlineListTree';

export type AssistantOutlineFileName = 'tag-tree.md' | 'moc-tree.md';

export interface GraphAssistantTrees {
	tagTree?: OutlineListTree;
	mocTree?: OutlineListTree;
}

/** 剥除 UTF-8 BOM（`\uFEFF`）。 */
function stripUtf8Bom(text: string): string {
	return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * 读取 `<graphRoot>/outline-assistant/<fileName>` 文本内容。
 * 缺失或非普通文件静默返回 `undefined`；其他 I/O 异常仅写 stderr 并降级。
 */
export function readAssistantOutlineFile(
	graphRoot: string,
	fileName: AssistantOutlineFileName,
): string | undefined {
	const filePath = path.join(graphRoot, ASSISTANT_DIR_NAME, fileName);
	try {
		if (!fs.statSync(filePath).isFile()) {
			return undefined;
		}
		return stripUtf8Bom(fs.readFileSync(filePath, 'utf8'));
	} catch (error) {
		const code = (error as NodeJS.ErrnoException)?.code;
		if (code !== 'ENOENT' && code !== 'ENOTDIR') {
			console.error(
				`[bri] 读取配置文件失败 (${filePath})，将按未配置降级：`,
				error instanceof Error ? error.message : String(error),
			);
		}
		return undefined;
	}
}

/** 按需加载并解析图谱的 `tag-tree.md` 与 `moc-tree.md`。 */
export function loadAssistantTrees(graphRoot: string): GraphAssistantTrees {
	const tagFilePath = path.join(graphRoot, ASSISTANT_DIR_NAME, 'tag-tree.md');
	const mocFilePath = path.join(graphRoot, ASSISTANT_DIR_NAME, 'moc-tree.md');

	const tagRaw = readAssistantOutlineFile(graphRoot, 'tag-tree.md');
	const mocRaw = readAssistantOutlineFile(graphRoot, 'moc-tree.md');

	return {
		tagTree:
			tagRaw !== undefined
				? parseOutlineListTree(tagRaw, {
						stripHashPrefix: true,
						filePath: tagFilePath,
					})
				: undefined,
		mocTree:
			mocRaw !== undefined
				? parseOutlineListTree(mocRaw, {
						stripHashPrefix: false,
						filePath: mocFilePath,
						inferSingleRootAsIndex: true,
					})
				: undefined,
	};
}
