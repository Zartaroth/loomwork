const CONTEXT = 3;

type Op = { readonly kind: ' ' | '-' | '+'; readonly text: string };

/** Line operations from the longest common subsequence of both texts. */
function lineOps(before: readonly string[], after: readonly string[]): Op[] {
  const table: number[][] = Array.from({ length: before.length + 1 }, () =>
    new Array<number>(after.length + 1).fill(0),
  );
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      table[i]![j] =
        before[i] === after[j]
          ? table[i + 1]![j + 1]! + 1
          : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length && j < after.length) {
    if (before[i] === after[j]) {
      ops.push({ kind: ' ', text: before[i]! });
      i += 1;
      j += 1;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) {
      ops.push({ kind: '-', text: before[i]! });
      i += 1;
    } else {
      ops.push({ kind: '+', text: after[j]! });
      j += 1;
    }
  }
  before.slice(i).forEach((text) => ops.push({ kind: '-', text }));
  after.slice(j).forEach((text) => ops.push({ kind: '+', text }));
  return ops;
}

function splitLines(text: string): string[] {
  const lines = text.split('\n');
  return lines[lines.length - 1] === '' ? lines.slice(0, -1) : lines;
}

/** Indexes of the changed operations, grouped into hunks that share context. */
function hunkRanges(ops: readonly Op[]): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  ops.forEach((op, index) => {
    if (op.kind === ' ') {
      return;
    }
    const start = Math.max(0, index - CONTEXT);
    const end = Math.min(ops.length, index + CONTEXT + 1);
    const last = ranges[ranges.length - 1];
    if (last !== undefined && start <= last[1]) {
      last[1] = end;
    } else {
      ranges.push([start, end]);
    }
  });
  return ranges;
}

/** A unified diff of `before` to `after`, or an empty string when they are equal. */
export function unifiedDiff(file: string, before: string, after: string): string {
  const ops = lineOps(splitLines(before), splitLines(after));
  const lines = [`--- a/${file}`, `+++ b/${file}`];
  for (const [start, end] of hunkRanges(ops)) {
    const slice = ops.slice(start, end);
    const oldStart = ops.slice(0, start).filter((op) => op.kind !== '+').length + 1;
    const newStart = ops.slice(0, start).filter((op) => op.kind !== '-').length + 1;
    const oldCount = slice.filter((op) => op.kind !== '+').length;
    const newCount = slice.filter((op) => op.kind !== '-').length;
    lines.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    lines.push(...slice.map((op) => `${op.kind}${op.text}`));
  }
  return lines.length === 2 ? '' : lines.join('\n');
}
