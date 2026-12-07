import { resolveAreaChecks, substituteCommandPlaceholders, type TddConfig } from '../domain/tdd.ts';
import {
  buildCompactTestSummaryLine,
  extractTestFailures,
  type TestRunResult,
  type VerifyEvidenceEntry,
} from '../domain/test-runner.ts';
import type { LockedBacklogContext, TestTicketOptions } from './service-types.ts';
import { prepareTicketTestContext } from './tdd-ops.ts';
import type { Ticket, TicketId } from '../domain/types.ts';
import { listChangedFilesSinceBase, resolveBaseAndMergeBase } from '../infra/code-git.ts';
import type { BacklogLocations } from '../infra/worktree.ts';
import type { CommitAndPushFn } from './service-ops.ts';
import { runShellCommand } from '../infra/command-runner.ts';
import { writeTicketRunLog } from '../infra/run-logs.ts';

export interface TddWorkflowHost {
  mutateTicket: <TResult>(
    lockOwner: string,
    id: TicketId,
    fn: (ticket: Ticket, ctx: LockedBacklogContext) => Promise<TResult> | TResult,
  ) => Promise<TResult>;
  resolveLocations: () => Promise<BacklogLocations>;
  commitFn: CommitAndPushFn;
  env: NodeJS.ProcessEnv;
}

export async function runTestWorkflow(
  host: TddWorkflowHost,
  id: TicketId,
  options: TestTicketOptions = {},
): Promise<TestRunResult> {
  const locations = await host.resolveLocations();
  const prepared = await host.mutateTicket('test', id, (ticket, ctx) =>
    prepareTicketTestContext(ticket, ctx, locations, host.commitFn),
  );
  return executeTicketTestsRun({
    ...prepared,
    all: options.all === true,
    env: host.env,
  });
}

export interface RunTicketTestsInput {
  ticketId: TicketId;
  backlogDir: string;
  codeWorktreeDir: string;
  tddConfig: TddConfig;
  all: boolean;
  env?: NodeJS.ProcessEnv;
}

/**
 * Ejecuta `test <id> [--all]` fuera del bloqueo del backlog: resuelve `{base}` y los
 * ficheros cambiados, omite si no hay cambios (salvo `--all`), guarda el log completo en
 * `.loomwork/runs/<ticket>/<n>.log` y devuelve el resultado compacto.
 */
export async function executeTicketTestsRun(input: RunTicketTestsInput): Promise<TestRunResult> {
  const { baseRef, mergeBaseSha } = await resolveBaseAndMergeBase(
    input.codeWorktreeDir,
    input.tddConfig.baseBranch,
  );
  const changedFiles = await listChangedFilesSinceBase(input.codeWorktreeDir, mergeBaseSha);

  if (!input.all && changedFiles.length === 0) {
    return {
      ticketId: input.ticketId,
      ok: true,
      skipped: true,
      all: false,
      baseRef,
      baseCommit: mergeBaseSha,
      changedFiles: [],
      command: null,
      exitCode: 0,
      durationMs: 0,
      logPath: null,
      output: '',
      summary: buildCompactTestSummaryLine({
        ticketId: input.ticketId,
        ok: true,
        skipped: true,
        all: false,
        baseRef,
        baseCommit: mergeBaseSha,
        exitCode: 0,
        durationMs: 0,
        logPath: null,
        rawOutput: '',
      }),
      failures: [],
    };
  }

  const template = input.all ? input.tddConfig.testCommand : input.tddConfig.relatedCommand;
  const command = substituteCommandPlaceholders(template, {
    base: mergeBaseSha,
    files: changedFiles,
  });

  const run = await runShellCommand(input.codeWorktreeDir, command, input.env);
  const logBody = `$ ${command}\n\n${run.output}`;
  const { relativeLogPath } = await writeTicketRunLog(input.backlogDir, input.ticketId, logBody);

  const failures = run.ok ? [] : extractTestFailures(run.output);
  const summary = buildCompactTestSummaryLine({
    ticketId: input.ticketId,
    ok: run.ok,
    skipped: false,
    all: input.all,
    baseRef,
    baseCommit: mergeBaseSha,
    exitCode: run.exitCode,
    durationMs: run.durationMs,
    logPath: relativeLogPath,
    rawOutput: run.output,
  });

  return {
    ticketId: input.ticketId,
    ok: run.ok,
    skipped: false,
    all: input.all,
    baseRef,
    baseCommit: mergeBaseSha,
    changedFiles,
    command,
    exitCode: run.exitCode,
    durationMs: run.durationMs,
    logPath: relativeLogPath,
    output: run.output,
    summary,
    failures,
  };
}

export interface RunVerifyEvidenceInput {
  ticketId: TicketId;
  backlogDir: string;
  codeWorktreeDir: string;
  tddConfig: TddConfig;
  contractTests: readonly string[];
  areas: readonly string[];
  env?: NodeJS.ProcessEnv;
}

/**
 * Ejecuta una vez cada comando de `verify` en orden (§9.5):
 * 1) tests del contrato (`relatedCommand` con `tdd.tests`),
 * 2) tests afectados (`testCommand`),
 * 3) checks declarados para las áreas del ticket.
 */
export async function executeVerifyEvidenceRuns(
  input: RunVerifyEvidenceInput,
): Promise<VerifyEvidenceEntry[]> {
  const { mergeBaseSha } = await resolveBaseAndMergeBase(
    input.codeWorktreeDir,
    input.tddConfig.baseBranch,
  );
  const changedFiles = await listChangedFilesSinceBase(input.codeWorktreeDir, mergeBaseSha);

  const scheduled: Array<{ kind: VerifyEvidenceEntry['kind']; command: string }> = [];

  if (input.contractTests.length > 0) {
    scheduled.push({
      kind: 'contract-tests',
      command: substituteCommandPlaceholders(input.tddConfig.relatedCommand, {
        base: mergeBaseSha,
        files: input.contractTests,
      }),
    });
  }

  scheduled.push({
    kind: 'test',
    command: substituteCommandPlaceholders(input.tddConfig.testCommand, {
      base: mergeBaseSha,
      files: changedFiles,
    }),
  });

  for (const checkTemplate of resolveAreaChecks(input.areas, input.tddConfig.checks)) {
    scheduled.push({
      kind: 'check',
      command: substituteCommandPlaceholders(checkTemplate, {
        base: mergeBaseSha,
        files: changedFiles,
      }),
    });
  }

  const evidence: VerifyEvidenceEntry[] = [];
  for (const step of scheduled) {
    const run = await runShellCommand(input.codeWorktreeDir, step.command, input.env);
    const logBody = `$ ${step.command}\n\n${run.output}`;
    const { relativeLogPath } = await writeTicketRunLog(input.backlogDir, input.ticketId, logBody);
    evidence.push({
      kind: step.kind,
      command: step.command,
      ok: run.ok,
      exitCode: run.exitCode,
      durationMs: run.durationMs,
      logPath: relativeLogPath,
    });
  }

  return evidence;
}
