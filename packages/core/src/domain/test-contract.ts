import { normalizeContent, updateFenceState } from './sections.ts';

export type ContractViolationRule =
  'deleted-or-renamed' | 'skipped-or-focused' | 'fewer-expects' | 'weakened-matcher';

export interface ContractFinding {
  rule: ContractViolationRule;
  message: string;
}

export interface EvaluateTestFileContractInput {
  file: string;
  redContent: string;
  headContent: string | null;
  renamedTo?: string | null;
}

export interface ContractFileResult {
  file: string;
  status: 'ok' | 'flagged' | 'unlocked';
  findings: ContractFinding[];
  unlockReason?: string;
}

interface DiffHunk {
  removed: string[];
  added: string[];
}

function splitLines(content: string): string[] {
  const normalized = content.replace(/\r\n/g, '\n');
  return normalized.length === 0 ? [] : normalized.split('\n');
}

function isCommentOnlyLine(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.length === 0 ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('*')
  );
}

/**
 * Calcula hunks `(removed, added)` mediante LCS tras recortar prefijo y sufijo comunes.
 */
function computeDiffHunks(redLines: readonly string[], headLines: readonly string[]): DiffHunk[] {
  let prefix = 0;
  while (
    prefix < redLines.length &&
    prefix < headLines.length &&
    redLines[prefix] === headLines[prefix]
  ) {
    prefix += 1;
  }

  const a = redLines.slice(prefix);
  const b = headLines.slice(prefix);
  if (a.length === 0 && b.length === 0) {
    return [];
  }
  if (a.length === 0 || b.length === 0) {
    return [{ removed: [...a], added: [...b] }];
  }

  // Guarda de complejidad para ficheros muy grandes.
  if (a.length * b.length > 2_000_000) {
    return [{ removed: [...a], added: [...b] }];
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));

  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        const down = nextRow[j] ?? 0;
        const right = row[j + 1] ?? 0;
        row[j] = down >= right ? down : right;
      }
    }
  }

  const hunks: DiffHunk[] = [];
  let current: DiffHunk | null = null;
  const flush = (): void => {
    if (current && (current.removed.length > 0 || current.added.length > 0)) {
      hunks.push(current);
    }
    current = null;
  };

  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && a[i] === b[j]) {
      flush();
      i += 1;
      j += 1;
    } else if (i < m && (j === n || (dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0))) {
      current ??= { removed: [], added: [] };
      current.removed.push(a[i]!);
      i += 1;
    } else if (j < n) {
      current ??= { removed: [], added: [] };
      current.added.push(b[j]!);
      j += 1;
    }
  }
  flush();

  return hunks;
}

function countMatches(text: string, regex: RegExp): number {
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  let count = 0;
  while (re.exec(text) !== null) {
    count += 1;
  }
  return count;
}

const SKIP_OR_FOCUS_REGEX =
  /(?:\b(?:xit|xdescribe|xtest)\s*\(|\.(?:skip|only|todo)(?:\s*\(|\s*\.))/g;
const EXPECT_CALL_REGEX = /\bexpect\s*\(/g;
const STRICT_EQUAL_REGEX = /\.\s*(?:toEqual|toStrictEqual)\s*\(/g;
const WEAK_FROM_EQUAL_REGEX = /\.\s*(?:toMatchObject|toBeTruthy|toBeDefined)\s*\(/g;
const TO_BE_LITERAL_REGEX =
  /\.\s*toBe\s*\(\s*(?:'[^'\n]*'|"[^"\n]*"|`[^`\n]*`|-?\d+(?:\.\d+)?|true|false|null|undefined)\s*\)/g;
const TRUTHY_OR_DEFINED_REGEX = /\.\s*(?:toBeTruthy|toBeDefined)\s*\(/g;
const TO_THROW_WITH_ARG_REGEX = /\.\s*toThrow\s*\(\s*[^)\s][^)]*\)/g;
const TO_THROW_EMPTY_REGEX = /\.\s*toThrow\s*\(\s*\)/g;
const EXPECT_ANY_REGEX = /\bexpect\s*\.\s*(?:any|anything)\s*\(/g;
const ANY_LITERAL_REGEX =
  /(?:'[^'\n]*'|"[^"\n]*"|`[^`\n]*`|\b\d+(?:\.\d+)?\b|\btrue\b|\bfalse\b|\bnull\b|\bundefined\b)/;

function detectAddedSkipOrFocus(hunks: readonly DiffHunk[]): ContractFinding[] {
  // Descuenta líneas idénticas que solo cambiaron de posición dentro del fichero.
  const removedCounts = new Map<string, number>();
  for (const hunk of hunks) {
    for (const line of hunk.removed) {
      const key = line.trim();
      removedCounts.set(key, (removedCounts.get(key) ?? 0) + 1);
    }
  }

  for (const hunk of hunks) {
    const addedFiltered: string[] = [];
    for (const line of hunk.added) {
      if (isCommentOnlyLine(line)) {
        continue;
      }
      const key = line.trim();
      const avail = removedCounts.get(key) ?? 0;
      if (avail > 0) {
        removedCounts.set(key, avail - 1);
        continue;
      }
      addedFiltered.push(line);
    }
    const addedCount = countMatches(addedFiltered.join('\n'), SKIP_OR_FOCUS_REGEX);
    const removedActive = hunk.removed.filter((l) => !isCommentOnlyLine(l)).join('\n');
    const removedCount = countMatches(removedActive, SKIP_OR_FOCUS_REGEX);
    if (addedCount > removedCount) {
      return [
        {
          rule: 'skipped-or-focused',
          message: 'Added .skip, .only, .todo, xit, xdescribe, or xtest call.',
        },
      ];
    }
  }
  return [];
}

function detectFewerExpects(redContent: string, headContent: string): ContractFinding[] {
  const redActive = splitLines(redContent)
    .filter((l) => !isCommentOnlyLine(l))
    .join('\n');
  const headActive = splitLines(headContent)
    .filter((l) => !isCommentOnlyLine(l))
    .join('\n');
  const redCount = countMatches(redActive, EXPECT_CALL_REGEX);
  const headCount = countMatches(headActive, EXPECT_CALL_REGEX);
  if (headCount < redCount) {
    return [
      {
        rule: 'fewer-expects',
        message: `Fewer expect( calls in file (${headCount} < ${redCount}).`,
      },
    ];
  }
  return [];
}

function detectWeakenedMatchers(hunks: readonly DiffHunk[]): ContractFinding[] {
  const findings: ContractFinding[] = [];
  const seenMessages = new Set<string>();
  const pushFinding = (message: string): void => {
    if (!seenMessages.has(message)) {
      seenMessages.add(message);
      findings.push({ rule: 'weakened-matcher', message });
    }
  };

  for (const hunk of hunks) {
    if (hunk.removed.length === 0 || hunk.added.length === 0) {
      continue;
    }
    const removedText = hunk.removed.filter((l) => !isCommentOnlyLine(l)).join('\n');
    const addedText = hunk.added.filter((l) => !isCommentOnlyLine(l)).join('\n');

    if (
      countMatches(removedText, STRICT_EQUAL_REGEX) > countMatches(addedText, STRICT_EQUAL_REGEX) &&
      countMatches(addedText, WEAK_FROM_EQUAL_REGEX) >
        countMatches(removedText, WEAK_FROM_EQUAL_REGEX)
    ) {
      pushFinding('toEqual/toStrictEqual weakened to toMatchObject/toBeTruthy/toBeDefined.');
    }

    if (
      countMatches(removedText, TO_BE_LITERAL_REGEX) >
        countMatches(addedText, TO_BE_LITERAL_REGEX) &&
      countMatches(addedText, TRUTHY_OR_DEFINED_REGEX) >
        countMatches(removedText, TRUTHY_OR_DEFINED_REGEX)
    ) {
      pushFinding('toBe(literal) weakened to toBeTruthy/toBeDefined.');
    }

    if (
      countMatches(removedText, TO_THROW_WITH_ARG_REGEX) >
        countMatches(addedText, TO_THROW_WITH_ARG_REGEX) &&
      countMatches(addedText, TO_THROW_EMPTY_REGEX) >
        countMatches(removedText, TO_THROW_EMPTY_REGEX)
    ) {
      pushFinding('toThrow(arg) weakened to toThrow().');
    }

    if (
      countMatches(addedText, EXPECT_ANY_REGEX) > countMatches(removedText, EXPECT_ANY_REGEX) &&
      ANY_LITERAL_REGEX.test(removedText)
    ) {
      pushFinding('Literal assertion replaced by expect.any(/expect.anything(.');
    }
  }

  return findings;
}

/**
 * Evalúa las cuatro reglas heurísticas de bloqueo sobre un fichero de test del contrato (§9.2).
 */
export function evaluateTestFileContract(input: EvaluateTestFileContractInput): ContractFinding[] {
  if (input.headContent === null) {
    return [
      {
        rule: 'deleted-or-renamed',
        message: input.renamedTo
          ? `Contract test renamed to ${input.renamedTo}.`
          : 'Contract test file was deleted.',
      },
    ];
  }

  const redLines = splitLines(input.redContent);
  const headLines = splitLines(input.headContent);
  const hunks = computeDiffHunks(redLines, headLines);

  return [
    ...detectAddedSkipOrFocus(hunks),
    ...detectFewerExpects(input.redContent, input.headContent),
    ...detectWeakenedMatchers(hunks),
  ];
}

function escapeTableCell(value: string): string {
  return value
    .replace(/\|/g, '\\|')
    .replace(/\r?\n+/g, ' ')
    .trim();
}

export interface RenderTestContractOptions {
  rebasedFrom?: string;
  rebasedTo?: string;
}

/**
 * Renderiza la subsección `### Test contract` para `## Report`.
 */
export function renderTestContractSection(
  results: readonly ContractFileResult[],
  options: RenderTestContractOptions = {},
): string {
  const lines: string[] = ['### Test contract', ''];
  if (options.rebasedFrom && options.rebasedTo) {
    lines.push(
      `Red commit \`${options.rebasedFrom.slice(0, 7)}\` was rebased to \`${options.rebasedTo.slice(0, 7)}\` (matched by git patch-id).`,
      '',
    );
  }
  lines.push('| File | Status | Findings |', '| --- | --- | --- |');
  for (const row of results) {
    let findingsText = '—';
    if (row.status === 'unlocked') {
      findingsText = `unlocked (${row.unlockReason ?? 'approved'})`;
    } else if (row.findings.length > 0) {
      findingsText = row.findings.map((f) => `[${f.rule}] ${f.message}`).join('; ');
    }
    lines.push(
      `| \`${escapeTableCell(row.file)}\` | ${row.status} | ${escapeTableCell(findingsText)} |`,
    );
  }
  return lines.join('\n');
}

function findReportSubsectionRange(
  lines: readonly string[],
  subsectionHeading: string,
): { startIdx: number; endIdx: number } | null {
  const targetKey = subsectionHeading.trim().toLowerCase();
  let fence: { char: '`' | '~'; length: number } | null = null;
  let startIdx = -1;
  let endIdx = lines.length;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? '').trim();
    const nextFence = updateFenceState(trimmed, fence);
    if (nextFence !== fence) {
      fence = nextFence;
      continue;
    }
    if (fence) {
      continue;
    }
    if (startIdx === -1) {
      if (trimmed.toLowerCase() === targetKey) {
        startIdx = i;
      }
    } else if (/^#{1,3}\s/.test(trimmed)) {
      endIdx = i;
      break;
    }
  }

  return startIdx === -1 ? null : { startIdx, endIdx };
}

/**
 * Extrae una subsección `### <título>` completa de `## Report`, o `null` si no existe.
 */
export function extractReportSubsection(
  reportMarkdown: string,
  subsectionHeading: string,
): string | null {
  const existing = normalizeContent(reportMarkdown);
  if (existing.length === 0) {
    return null;
  }
  const lines = existing.split('\n');
  const range = findReportSubsectionRange(lines, subsectionHeading);
  if (!range) {
    return null;
  }
  return normalizeContent(lines.slice(range.startIdx, range.endIdx).join('\n'));
}

/**
 * Inserta o reemplaza una subsección `### <título>` dentro de `## Report`, conservando el resto del contenido.
 */
export function upsertReportSubsection(
  reportMarkdown: string,
  subsectionHeading: string,
  sectionBlock: string,
): string {
  const existing = normalizeContent(reportMarkdown);
  const block = normalizeContent(sectionBlock);
  if (existing.length === 0) {
    return block;
  }

  const lines = existing.split('\n');
  const range = findReportSubsectionRange(lines, subsectionHeading);
  if (!range) {
    return `${existing}\n\n${block}`;
  }

  const before = normalizeContent(lines.slice(0, range.startIdx).join('\n'));
  const after = normalizeContent(lines.slice(range.endIdx).join('\n'));
  return [before, block, after].filter((part) => part.length > 0).join('\n\n');
}
