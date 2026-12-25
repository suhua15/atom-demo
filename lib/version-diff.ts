export type DiffLineKind = "context" | "add" | "del";

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

export interface DiffHunk {
  oldStart: number;
  newStart: number;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  status: "added" | "removed" | "modified";
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

interface DiffOp {
  kind: DiffLineKind;
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

const CONTEXT_LINES = 3;
// 超过该单元格数改用“整段删除 + 整段新增”，避免大文件 DP 内存与耗时失控
const MAX_DP_CELLS = 1_000_000;

function splitLines(content: string): string[] {
  if (content.length === 0) return [];
  return content.replace(/\n$/, "").split("\n");
}

/** 行级 LCS diff，返回按顺序的操作序列；超限时退化为全删全增。 */
function diffLines(oldLines: string[], newLines: string[]): DiffOp[] {
  const n = oldLines.length;
  const m = newLines.length;
  if (n * m > MAX_DP_CELLS) {
    return [
      ...oldLines.map((text, index) => ({ kind: "del" as const, text, oldLine: index + 1, newLine: null })),
      ...newLines.map((text, index) => ({ kind: "add" as const, text, oldLine: null, newLine: index + 1 })),
    ];
  }

  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        oldLines[i] === newLines[j]
          ? table[(i + 1) * width + (j + 1)] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + (j + 1)]);
    }
  }

  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      ops.push({ kind: "context", text: oldLines[i], oldLine: i + 1, newLine: j + 1 });
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + (j + 1)]) {
      ops.push({ kind: "del", text: oldLines[i], oldLine: i + 1, newLine: null });
      i += 1;
    } else {
      ops.push({ kind: "add", text: newLines[j], oldLine: null, newLine: j + 1 });
      j += 1;
    }
  }
  while (i < n) {
    ops.push({ kind: "del", text: oldLines[i], oldLine: i + 1, newLine: null });
    i += 1;
  }
  while (j < m) {
    ops.push({ kind: "add", text: newLines[j], oldLine: null, newLine: j + 1 });
    j += 1;
  }
  return ops;
}

/** 把操作序列压成带上下文（前后各 3 行）的 hunk 列表。 */
function buildHunks(ops: DiffOp[]): DiffHunk[] {
  const keep = new Array<boolean>(ops.length).fill(false);
  for (let index = 0; index < ops.length; index += 1) {
    if (ops[index].kind === "context") continue;
    const from = Math.max(0, index - CONTEXT_LINES);
    const to = Math.min(ops.length - 1, index + CONTEXT_LINES);
    for (let cursor = from; cursor <= to; cursor += 1) keep[cursor] = true;
  }

  const hunks: DiffHunk[] = [];
  let current: DiffLine[] | null = null;
  let oldBefore = 0;
  let newBefore = 0;
  for (let index = 0; index < ops.length; index += 1) {
    const op = ops[index];
    if (keep[index]) {
      if (!current) {
        current = [];
        hunks.push({ oldStart: oldBefore + 1, newStart: newBefore + 1, lines: current });
      }
      current.push({ kind: op.kind, text: op.text, oldLine: op.oldLine, newLine: op.newLine });
    } else {
      current = null;
    }
    if (op.kind !== "add") oldBefore += 1;
    if (op.kind !== "del") newBefore += 1;
  }
  return hunks;
}

/** 对比两个版本的文件快照，只返回发生变化的文件（按路径排序）。 */
export function diffFileMaps(base: Record<string, string>, target: Record<string, string>): FileDiff[] {
  const paths = new Set([...Object.keys(base), ...Object.keys(target)]);
  const diffs: FileDiff[] = [];
  for (const path of [...paths].sort()) {
    const hasBase = Object.prototype.hasOwnProperty.call(base, path);
    const hasTarget = Object.prototype.hasOwnProperty.call(target, path);
    if (hasBase && hasTarget && base[path] === target[path]) continue;

    const status = !hasBase ? "added" : !hasTarget ? "removed" : "modified";
    const ops = diffLines(splitLines(hasBase ? base[path] : ""), splitLines(hasTarget ? target[path] : ""));
    let additions = 0;
    let deletions = 0;
    for (const op of ops) {
      if (op.kind === "add") additions += 1;
      else if (op.kind === "del") deletions += 1;
    }
    diffs.push({ path, status, additions, deletions, hunks: buildHunks(ops) });
  }
  return diffs;
}
