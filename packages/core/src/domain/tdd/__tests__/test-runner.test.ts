import { describe, expect, it } from 'vitest';
import {
  extractReportSubsection,
  renderTestContractSection,
  upsertReportSubsection,
} from '../report-sections.ts';
import {
  buildCompactTestSummaryLine,
  extractTestFailures,
  extractTestSummary,
  formatRunDuration,
  formatTestRunResult,
  renderEvidenceSection,
  stripAnsi,
  type TestRunResult,
} from '../test-runner.ts';

describe('test runner formatting and evidence', () => {
  it('strips ANSI sequences and formats durations compactly', () => {
    expect(stripAnsi('\x1b[31mFAIL\x1b[39m src/a.test.ts')).toBe('FAIL src/a.test.ts');
    expect(formatRunDuration(0)).toBe('0ms');
    expect(formatRunDuration(450)).toBe('450ms');
    expect(formatRunDuration(1523)).toBe('1.52s');
  });

  it('extracts Vitest failures without passing lines and summarizes metrics', () => {
    const output = [
      ' RUN  v5.1.2 /tmp/repo',
      ' ✓ src/ok.test.ts (2 tests) 5ms',
      ' ❯ src/broken.test.ts (1 test | 1 failed) 12ms',
      '   × broken > fails',
      '',
      '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
      ' FAIL  src/broken.test.ts > broken > fails',
      'AssertionError: expected 1 to be 2',
      '⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯',
      ' Test Files  1 failed | 1 passed (2)',
      '      Tests  1 failed | 1 passed (2)',
      '   Duration  0.22s',
    ].join('\n');

    expect(extractTestFailures(output)).toEqual([
      ' FAIL  src/broken.test.ts > broken > fails',
      'AssertionError: expected 1 to be 2',
    ]);
    expect(extractTestSummary(output)).toBe(
      'Test Files 1 failed | 1 passed (2), Tests 1 failed | 1 passed (2) (0.22s)',
    );
  });

  it('falls back to error/tail lines when non-Vitest command fails', () => {
    const output = '✓ precheck ok\nError: missing module foo\nexit 1\n';
    expect(extractTestFailures(output)).toEqual(['Error: missing module foo']);
    expect(extractTestFailures('line one\nline two\n')).toEqual(['line one', 'line two']);
  });

  it('formats passing TestRunResult as a single line and failing with failures + summary', () => {
    const passResult: TestRunResult = {
      ticketId: 'LW-0029',
      ok: true,
      skipped: false,
      all: false,
      baseRef: 'develop',
      baseCommit: 'abcdef1234567',
      changedFiles: ['packages/core/src/a.ts'],
      command: 'pnpm vitest related --run packages/core/src/a.ts',
      exitCode: 0,
      durationMs: 150,
      logPath: '.loomwork/runs/LW-0029/1.log',
      output: '',
      summary: buildCompactTestSummaryLine({
        ticketId: 'LW-0029',
        ok: true,
        skipped: false,
        all: false,
        baseRef: 'develop',
        baseCommit: 'abcdef1234567',
        exitCode: 0,
        durationMs: 150,
        logPath: '.loomwork/runs/LW-0029/1.log',
        rawOutput: ' Test Files  1 passed (1)\n      Tests  3 passed (3)\n   Duration  0.15s\n',
      }),
      failures: [],
    };
    const formattedPass = formatTestRunResult(passResult);
    expect(formattedPass.split('\n')).toHaveLength(1);
    expect(formattedPass).toContain('.loomwork/runs/LW-0029/1.log');

    const failResult: TestRunResult = {
      ...passResult,
      ok: false,
      exitCode: 1,
      failures: ['FAIL  src/a.test.ts', 'AssertionError: boom'],
      summary: buildCompactTestSummaryLine({
        ticketId: 'LW-0029',
        ok: false,
        skipped: false,
        all: false,
        baseRef: 'develop',
        baseCommit: 'abcdef1234567',
        exitCode: 1,
        durationMs: 220,
        logPath: '.loomwork/runs/LW-0029/2.log',
        rawOutput: '',
      }),
    };
    const formattedFail = formatTestRunResult(failResult);
    expect(formattedFail).toContain('FAIL  src/a.test.ts');
    expect(formattedFail).toContain('AssertionError: boom');
    expect(formattedFail).toContain('.loomwork/runs/LW-0029/2.log');
  });

  it('renders Evidence table escaping pipes and backticks', () => {
    const md = renderEvidenceSection([
      {
        kind: 'contract-tests',
        command: 'pnpm vitest related --run a.test.ts',
        ok: true,
        exitCode: 0,
        durationMs: 320,
        logPath: '.loomwork/runs/LW-0029/1.log',
      },
      {
        kind: 'check',
        command: 'pnpm lint | cat',
        ok: false,
        exitCode: 1,
        durationMs: 1250,
        logPath: '.loomwork/runs/LW-0029/2.log',
      },
    ]);
    expect(md).toContain('### Evidence');
    expect(md).toContain('| Command | Result | Duration | Log |');
    expect(md).toContain(
      '| `pnpm vitest related --run a.test.ts` | pass | 320ms | `.loomwork/runs/LW-0029/1.log` |',
    );
    expect(md).toContain('| `pnpm lint \\| cat` | fail | 1.25s | `.loomwork/runs/LW-0029/2.log` |');
  });

  it('extracts subsections ignoring fenced code blocks and preserves surrounding sections', () => {
    const report = [
      'Free summary.',
      '',
      '```markdown',
      '### Evidence',
      'inside fence',
      '```',
      '',
      '### Evidence',
      '',
      '| Command | Result | Duration | Log |',
      '| --- | --- | --- | --- |',
      '| `pnpm lint` | pass | 10ms | `.loomwork/runs/LW-0029/1.log` |',
    ].join('\n');

    const extracted = extractReportSubsection(report, '### Evidence');
    expect(extracted).toContain('`pnpm lint` | pass');
    expect(extracted).not.toContain('inside fence');

    const merged = upsertReportSubsection('New free summary.', '### Evidence', extracted!);
    expect(merged).toContain('New free summary.');
    expect(merged).toContain('`pnpm lint` | pass');
  });

  it('renders Test contract no-red line when noRedPolicy is specified', () => {
    const noneSection = renderTestContractSection([], { noRedPolicy: 'none' });
    expect(noneSection).toBe('### Test contract\n\nTest contract: no red commit (policy none)');

    const optSection = renderTestContractSection([], { noRedPolicy: 'optional' });
    expect(optSection).toBe('### Test contract\n\nTest contract: no red commit (policy optional)');
  });
});
