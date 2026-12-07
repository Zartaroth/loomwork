import type { TicketId } from './types.ts';

export const VERIFY_OWNED_REPORT_SUBSECTIONS = ['### Test contract', '### Evidence'] as const;

export interface TestRunResult {
  ticketId: TicketId;
  ok: boolean;
  skipped: boolean;
  all: boolean;
  baseRef: string;
  baseCommit: string;
  changedFiles: string[];
  command: string | null;
  exitCode: number;
  durationMs: number;
  logPath: string | null;
  output: string;
  summary: string;
  failures: string[];
}

export interface VerifyEvidenceEntry {
  kind: 'contract-tests' | 'test' | 'check';
  command: string;
  ok: boolean;
  exitCode: number;
  durationMs: number;
  logPath: string;
}

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_REGEX = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

/**
 * Elimina secuencias ANSI de una salida de terminal.
 */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_REGEX, '');
}

/**
 * Formatea una duración en milisegundos de forma compacta (`15ms` o `0.15s`).
 */
export function formatRunDuration(durationMs: number): string {
  const clamped = Math.max(0, Math.round(durationMs));
  if (clamped < 1000) {
    return `${clamped}ms`;
  }
  return `${(clamped / 1000).toFixed(2)}s`;
}

function isPassingTestLine(trimmed: string): boolean {
  return (
    trimmed.startsWith('✓') ||
    trimmed.startsWith('✔') ||
    trimmed.startsWith('PASS ') ||
    /^RUN\s+v\d/.test(trimmed)
  );
}

function isVitestBannerStart(trimmed: string): boolean {
  return /^[⎯=-]{3,}\s*(?:Failed Tests|Unhandled Errors)\b/i.test(trimmed);
}

function isDividerLine(trimmed: string): boolean {
  return /^[⎯=-]{6,}$/.test(trimmed);
}

function isSummaryMetricLine(trimmed: string): boolean {
  return /^(?:Test Files|Tests|Snapshots|Start at|Duration)\s{2,}/i.test(trimmed);
}

/**
 * Extrae las líneas/bloques de fallo de la salida de Vitest, Turbo o de un comando genérico,
 * excluyendo las líneas de tests que pasaron.
 */
export function extractTestFailures(rawOutput: string): string[] {
  const clean = stripAnsi(rawOutput).replace(/\r\n/g, '\n');
  const lines = clean.split('\n');

  const bannerLines: string[] = [];
  let inBanner = false;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (isVitestBannerStart(trimmed)) {
      inBanner = true;
      continue;
    }
    if (inBanner) {
      if (isDividerLine(trimmed) || isSummaryMetricLine(trimmed)) {
        inBanner = false;
        continue;
      }
      if (trimmed.length > 0 && !isPassingTestLine(trimmed)) {
        bannerLines.push(rawLine.trimEnd());
      }
    }
  }
  if (bannerLines.length > 0) {
    return bannerLines;
  }

  const failureLines: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || isPassingTestLine(trimmed) || isSummaryMetricLine(trimmed)) {
      continue;
    }
    if (
      /^(?:FAIL\s|×\s|❯\s|ERROR\b|ERR_|SyntaxError:|TypeError:|ReferenceError:|AssertionError:|Error:)/i.test(
        trimmed,
      )
    ) {
      failureLines.push(rawLine.trimEnd());
    }
  }
  if (failureLines.length > 0) {
    return failureLines;
  }

  const fallback = lines
    .map((line) => line.trimEnd())
    .filter((line) => {
      const trimmed = line.trim();
      return trimmed.length > 0 && !isPassingTestLine(trimmed) && !isSummaryMetricLine(trimmed);
    });
  return fallback.slice(-25);
}

/**
 * Extrae un resumen en una sola línea a partir de métricas de Vitest o Turbo, si existen.
 */
export function extractTestSummary(rawOutput: string): string | null {
  const clean = stripAnsi(rawOutput).replace(/\r\n/g, '\n');
  const lines = clean.split('\n');

  let testFilesLine: string | null = null;
  let testsLine: string | null = null;
  let durationLine: string | null = null;
  let tasksLine: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^Test Files\s+/i.test(trimmed)) {
      testFilesLine = trimmed.replace(/\s+/g, ' ');
    } else if (/^Tests\s+/i.test(trimmed)) {
      testsLine = trimmed.replace(/\s+/g, ' ');
    } else if (/^Duration\s+/i.test(trimmed)) {
      durationLine = trimmed.replace(/^Duration\s+/i, '').trim();
    } else if (/^Tasks:\s+/i.test(trimmed)) {
      tasksLine = trimmed.replace(/\s+/g, ' ');
    }
  }

  const parts = [testFilesLine, testsLine].filter((p): p is string => p !== null);
  if (parts.length > 0) {
    const base = parts.join(', ');
    return durationLine ? `${base} (${durationLine})` : base;
  }
  if (tasksLine) {
    return durationLine ? `${tasksLine} (${durationLine})` : tasksLine;
  }
  return null;
}

/**
 * Construye una línea única de resumen para `test <id>`.
 */
export function buildCompactTestSummaryLine(input: {
  ticketId: TicketId;
  ok: boolean;
  skipped: boolean;
  all: boolean;
  baseRef: string;
  baseCommit: string;
  exitCode: number;
  durationMs: number;
  logPath: string | null;
  rawOutput: string;
}): string {
  if (input.skipped) {
    return `${input.ticketId}: SKIP — no changed files since ${input.baseCommit.slice(0, 7)} (${input.baseRef}); no tests executed.`;
  }
  const status = input.ok ? 'PASS' : 'FAIL';
  const mode = input.all ? 'all' : 'related';
  const parsedSummary = extractTestSummary(input.rawOutput);
  const detail =
    parsedSummary ??
    `${mode} (${input.ok ? formatRunDuration(input.durationMs) : `exit ${input.exitCode}, ${formatRunDuration(input.durationMs)}`})`;
  const logPart = input.logPath ? ` · log: ${input.logPath}` : '';
  return `${input.ticketId}: ${status} (${mode}) — ${detail}${logPart}`;
}

/**
 * Formatea un `TestRunResult` para salida compacta de consola:
 * en verde devuelve exactamente 1 línea; en rojo, solo los fallos + la línea resumen.
 */
export function formatTestRunResult(result: TestRunResult): string {
  if (result.skipped || result.ok || result.failures.length === 0) {
    return result.summary;
  }
  return [...result.failures, result.summary].join('\n');
}

function escapeTableCell(value: string): string {
  return value
    .replace(/\|/g, '\\|')
    .replace(/\r?\n+/g, ' ')
    .trim();
}

function formatCodeCell(value: string): string {
  const escaped = escapeTableCell(value);
  return escaped.includes('`') ? `\`\` ${escaped} \`\`` : `\`${escaped}\``;
}

/**
 * Renderiza la subsección `### Evidence` para `## Report` (§9.5).
 */
export function renderEvidenceSection(entries: readonly VerifyEvidenceEntry[]): string {
  const lines = [
    '### Evidence',
    '',
    '| Command | Result | Duration | Log |',
    '| --- | --- | --- | --- |',
  ];
  for (const entry of entries) {
    const resultLabel = entry.ok ? 'pass' : 'fail';
    lines.push(
      `| ${formatCodeCell(entry.command)} | ${resultLabel} | ${formatRunDuration(entry.durationMs)} | ${formatCodeCell(entry.logPath)} |`,
    );
  }
  return lines.join('\n');
}
