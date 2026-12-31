import {
  BacklogError,
  canActorPerformAction,
  type ActorContext,
  type AllowedTransitionOption,
  type BacklogConfig,
  type DorReport,
  type Epic,
  type EpicGithubRef,
  type EpicId,
  type TestRunResult,
  type Ticket,
  type TicketFrontmatter,
  type TicketId,
  type TicketPhase,
  type TicketStatus,
} from '../../domain/index.ts';
import {
  readAllEpics,
  readAllTickets,
  readBacklogConfig,
  type BacklogLocations,
} from '../../infra/index.ts';
import { runMigrations, type MigrateOptions, type MigrateSummary } from '../../migrations/index.ts';
import { runBacklogCheck, type CheckResult } from '../check/index.ts';
import * as epicOps from '../epics/index.ts';
import { computeFlowMetrics, type FlowMetrics, type FlowMetricsOptions } from '../metrics/index.ts';
import { runInitBacklog, type BacklogInitOptions } from '../init/index.ts';
import { runMutationImportWorkflow } from '../mutation/index.ts';
import * as sectionOps from '../sections/index.ts';
import {
  createServiceRuntime,
  type BacklogServiceOptions,
  type ServiceRuntime,
} from '../shared/index.ts';
import type * as st from '../shared/service-types.ts';
import * as tddOps from '../tdd/index.ts';
import * as ticketOps from '../tickets/index.ts';
import { executeConfigSet, getConfigValueAtPath } from './config-ops.ts';
import * as ghRefs from './github-refs.ts';
import * as svcQueries from './service-queries.ts';

export { createSystemActorContext } from './github-refs.ts';
export type { BacklogServiceOptions };

/**
 * Single read and write core over the ticket backlog (`@loomwork/core`).
 */
export class BacklogService {
  private readonly rt: ServiceRuntime;

  constructor(options: st.BacklogServiceOptions = {}) {
    this.rt = createServiceRuntime(options);
  }

  asActor(actor: ActorContext): BacklogService {
    return new BacklogService({ ...this.rt.options, actorOverride: actor });
  }

  async getOriginUrl(): Promise<string | null> {
    if (!this.rt.git.getOriginUrl) return null;
    const locations = await this.resolveLocations();
    return this.rt.git.getOriginUrl(locations.mainWorktreeDir);
  }

  resolveLocations(): Promise<BacklogLocations> {
    return this.rt.resolveLocations();
  }

  async init(options: BacklogInitOptions = {}): Promise<st.InitBacklogResult> {
    return runInitBacklog({
      init: options,
      locations: await this.rt.resolveLocations(),
      git: this.rt.git,
      disablePush: this.rt.options.disablePush,
      lockOptions: this.rt.options.lockOptions,
    });
  }

  /**
   * Migrations rewrite the whole backlog: only the Owner or the Orchestrator may apply them.
   * Call it before reading or writing anything.
   */
  async assertCanMigrate(): Promise<void> {
    const perm = canActorPerformAction('migrate', await this.whoami());
    if (!perm.allowed) {
      throw new BacklogError('PERMISSION_DENIED', perm.reason);
    }
  }

  /** The roster commands are for the Owner and the Orchestrator, reading included. */
  async assertCanManageRoster(): Promise<void> {
    const perm = canActorPerformAction('roster', await this.whoami());
    if (!perm.allowed) {
      throw new BacklogError('PERMISSION_DENIED', perm.reason);
    }
  }

  async migrate(options: MigrateOptions = {}): Promise<MigrateSummary> {
    if (!options.dryRun) {
      await this.assertCanMigrate();
    }
    return runMigrations({
      cwd: this.rt.cwd,
      mainWorktreeDir: this.rt.options.mainWorktreeDir,
      env: this.rt.env,
      disablePush: this.rt.options.disablePush,
      lockOptions: this.rt.options.lockOptions,
      migrate: options,
    });
  }

  async getConfig() {
    return readBacklogConfig(await this.rt.resolveInitializedDir());
  }

  async configGet(key: string): Promise<st.ConfigGetResult> {
    return getConfigValueAtPath(await this.getConfig(), key);
  }

  configSet(key: string, value: unknown): Promise<st.ConfigSetResult> {
    return this.rt.withLockedBacklog('config:set', (c) =>
      executeConfigSet(c, key, value, this.rt.commitFn),
    );
  }

  async listTicketsFull(): Promise<Ticket[]> {
    return readAllTickets(await this.rt.resolveInitializedDir());
  }

  /** Flow metrics (lead time, cycle time, review rounds…) from the history of every ticket. */
  async metrics(options: FlowMetricsOptions = {}): Promise<FlowMetrics> {
    const tickets = await readAllTickets(await this.rt.resolveInitializedDir());
    return computeFlowMetrics(
      tickets.map((ticket) => ticket.frontmatter),
      options,
    );
  }

  async listEpicsFull(): Promise<Epic[]> {
    return readAllEpics(await this.rt.resolveInitializedDir());
  }

  async whoami(): Promise<ActorContext> {
    const loc = await this.rt.resolveLocations();
    return svcQueries.resolveServiceWhoami(
      loc.backlogDir,
      this.rt.options.actorOverride,
      this.rt.actorResolver,
      { currentWorktreeDir: loc.currentWorktreeDir, mainWorktreeDir: loc.mainWorktreeDir },
    );
  }

  async list(filter: st.ListTicketsFilter = {}): Promise<TicketFrontmatter[]> {
    return svcQueries.queryFilteredTickets(await this.rt.resolveInitializedDir(), filter, (t) =>
      this.rt.resolveActorForTickets(t),
    );
  }

  async show(id: TicketId): Promise<Ticket> {
    return svcQueries.queryShowTicket(await this.rt.resolveInitializedDir(), id);
  }

  async board(phaseFilter?: TicketPhase): Promise<ticketOps.BoardSummary> {
    return svcQueries.queryBoardSummary(await this.rt.resolveInitializedDir(), phaseFilter);
  }

  async dor(id: TicketId): Promise<DorReport> {
    return svcQueries.queryDorReport(await this.rt.resolveInitializedDir(), id);
  }

  async check(): Promise<CheckResult> {
    return runBacklogCheck(await this.rt.resolveInitializedDir());
  }

  async allowedTransitions(id: TicketId): Promise<readonly AllowedTransitionOption[]> {
    return svcQueries.queryAllowedTransitions(await this.rt.resolveInitializedDir(), id, (t) =>
      this.rt.resolveActorForTickets(t),
    );
  }

  create(input: st.CreateTicketInput): Promise<st.MutationResult> {
    return ticketOps.createTicket(this.rt, input);
  }

  propose(input: st.ProposeTicketInput): Promise<st.MutationResult> {
    return ticketOps.proposeTicket(this.rt, input);
  }

  edit(id: TicketId, patch: st.EditTicketInput): Promise<st.MutationResult> {
    return ticketOps.editTicket(this.rt, id, patch);
  }

  assign(
    id: TicketId,
    dispatchId: string,
    explicitSessionId?: string | null,
    explicitWorktree?: string | null,
  ): Promise<st.MutationResult> {
    return ticketOps.assignTicket(this.rt, id, dispatchId, explicitSessionId, explicitWorktree);
  }

  move(
    id: TicketId,
    toStatus: TicketStatus,
    options: st.MoveTicketOptions = {},
  ): Promise<st.MutationResult> {
    return ticketOps.moveTicket(this.rt, id, toStatus, options);
  }

  approve(id: TicketId): Promise<st.MutationResult> {
    return ticketOps.assertStatusAndMove(this.rt, id, 'proposed', 'approve', 'backlog');
  }

  reject(id: TicketId, reason: string): Promise<st.MutationResult> {
    return ticketOps.assertStatusAndMove(this.rt, id, 'proposed', 'reject', 'discarded', {
      reason,
    });
  }

  start(
    id: TicketId,
    options: { branch?: string; force?: boolean } = {},
  ): Promise<st.MutationResult> {
    return ticketOps.assertStatusAndMove(this.rt, id, 'ready', 'start', 'planning', options);
  }

  planSubmit(id: TicketId): Promise<st.MutationResult> {
    return ticketOps.planSubmitTicket(this.rt, id);
  }

  planApprove(id: TicketId): Promise<st.MutationResult> {
    return ticketOps.assertStatusAndMove(this.rt, id, 'plan-review', 'plan-approve', 'in-progress');
  }

  planReject(id: TicketId, reason: string): Promise<st.MutationResult> {
    return ticketOps.assertStatusAndMove(this.rt, id, 'plan-review', 'plan-reject', 'planning', {
      reason,
    });
  }

  block(id: TicketId, reason: string): Promise<st.MutationResult> {
    return ticketOps.assertStatusAndMove(this.rt, id, 'in-progress', 'block', 'blocked', {
      reason,
    });
  }

  unblock(id: TicketId): Promise<st.MutationResult> {
    return ticketOps.assertStatusAndMove(this.rt, id, 'blocked', 'unblock', 'in-progress');
  }

  review(id: TicketId, pr: number, branch?: string): Promise<st.MutationResult> {
    return ticketOps.assertStatusAndMove(this.rt, id, 'in-progress', 'review', 'in-review', {
      pr,
      branch,
    });
  }

  requestChanges(id: TicketId, reason: string): Promise<st.MutationResult> {
    return ticketOps.assertStatusAndMove(
      this.rt,
      id,
      'in-review',
      'request-changes',
      'in-progress',
      { reason },
    );
  }

  discard(id: TicketId, reason: string): Promise<st.MutationResult> {
    return ticketOps.moveTicket(this.rt, id, 'discarded', { reason });
  }

  plan(id: TicketId, content: string): Promise<st.MutationResult> {
    return sectionOps.executeSectionUpdate(
      this.rt,
      'plan',
      id,
      (t, a, ts) => sectionOps.applyPlanToTicket(t, content, a, ts),
      'plan',
    );
  }

  task(id: TicketId, taskId: string, options: { done: boolean }): Promise<st.MutationResult> {
    const label = options.done ? 'done' : 'pending';
    return sectionOps.executeSectionUpdate(
      this.rt,
      'task',
      id,
      (t, a, ts) => sectionOps.applyTaskToTicket(t, taskId, options.done, a, ts),
      `task ${taskId} ${label}`,
    );
  }

  log(id: TicketId, text: string): Promise<st.MutationResult> {
    return sectionOps.executeSectionUpdate(
      this.rt,
      'log',
      id,
      (t, a, ts) => sectionOps.applyLogToTicket(t, text, a, ts),
      'log',
    );
  }

  report(id: TicketId, content: string): Promise<st.MutationResult> {
    return sectionOps.executeSectionUpdate(
      this.rt,
      'report',
      id,
      (t, a, ts) => sectionOps.applyReportToTicket(t, content, a, ts),
      'report',
    );
  }

  comment(id: TicketId, text: string): Promise<st.MutationResult> {
    return this.log(id, text);
  }

  red(id: TicketId, options: st.RedTicketOptions = {}): Promise<st.MutationResult> {
    return tddOps.runRedWorkflow(this.rt, id, options);
  }

  test(id: TicketId, options: st.TestTicketOptions = {}): Promise<TestRunResult> {
    return tddOps.runTestWorkflow(this.rt, id, options);
  }

  verify(id: TicketId): Promise<st.VerifyContractResult> {
    return tddOps.runVerifyWorkflow(this.rt, id);
  }

  unlockTest(id: TicketId, options: st.UnlockTestOptions): Promise<st.MutationResult> {
    return tddOps.unlockTestWorkflow(this.rt, id, options);
  }

  importMutationReport(input: st.MutationImportInput): Promise<st.MutationImportResult> {
    return runMutationImportWorkflow(
      this.rt.cwd,
      input,
      (owner, fn) => this.rt.withLockedBacklog(owner, fn),
      this.rt.commitFn,
    );
  }

  saveGithubConfig(githubConfig: BacklogConfig['github']): Promise<st.SaveGithubConfigResult> {
    return this.rt.withLockedBacklog('sync:config', ({ backlogDir, actor }) =>
      ghRefs.persistGithubConfig(backlogDir, githubConfig, actor, this.rt.commitFn),
    );
  }

  saveTicketGithubRefs(
    updates: readonly st.TicketGithubRefUpdate[],
  ): Promise<st.SaveTicketGithubRefsResult> {
    if (updates.length === 0) {
      return Promise.resolve(ghRefs.emptySaveTicketGithubRefsResult());
    }
    return this.rt.withLockedBacklog('sync:refs', ({ backlogDir, actor }) =>
      ghRefs.persistTicketGithubRefs(backlogDir, updates, actor, this.rt.commitFn),
    );
  }

  saveEpicGithubRefs(updates: readonly { id: EpicId; github: EpicGithubRef }[]): Promise<{
    updatedIds: EpicId[];
    commitSha: string | null;
    pushStarted: boolean;
    retriedPendingPush: boolean;
  }> {
    if (updates.length === 0) {
      return Promise.resolve({
        updatedIds: [],
        commitSha: null,
        pushStarted: false,
        retriedPendingPush: false,
      });
    }
    return this.rt.withLockedBacklog('sync:epic-refs', ({ backlogDir, actor }) =>
      ghRefs.persistEpicGithubRefs(backlogDir, updates, actor, this.rt.commitFn),
    );
  }

  createEpic(input: st.CreateEpicInput): Promise<st.EpicMutationResult> {
    return this.rt.withLockedBacklog('epic:create', (c) =>
      epicOps.executeCreateEpic(c, input, this.rt.commitFn),
    );
  }

  editEpic(id: EpicId, patch: st.EditEpicInput): Promise<st.EpicMutationResult> {
    return this.rt.mutateEpic('epic:edit', id, (e, c) =>
      epicOps.executeEditEpic(e, c, patch, this.rt.commitFn),
    );
  }

  closeEpic(id: EpicId): Promise<st.EpicMutationResult> {
    return this.rt.mutateEpic('epic:close', id, (e, c) =>
      epicOps.executeCloseEpic(e, c, this.rt.commitFn),
    );
  }

  discardEpic(id: EpicId, reason: string): Promise<st.EpicMutationResult> {
    return this.rt.mutateEpic('epic:discard', id, (e, c) =>
      epicOps.executeDiscardEpic(e, c, reason, this.rt.commitFn),
    );
  }

  reopenEpic(id: EpicId, reason?: string): Promise<st.EpicMutationResult> {
    return this.rt.mutateEpic('epic:reopen', id, (e, c) =>
      epicOps.executeReopenEpic(e, c, reason, this.rt.commitFn),
    );
  }

  async listEpics(filter: st.ListEpicsFilter = {}): Promise<st.EpicListEntry[]> {
    return epicOps.queryEpicsList(await this.rt.resolveInitializedDir(), filter, (t) =>
      this.rt.resolveActorForTickets(t),
    );
  }

  async showEpic(id: EpicId): Promise<st.EpicDetail> {
    return epicOps.queryEpicDetail(await this.rt.resolveInitializedDir(), id, (t) =>
      this.rt.resolveActorForTickets(t),
    );
  }

  async resolveEpicSummary(id: EpicId): Promise<{ id: EpicId; title: string } | null> {
    return epicOps.resolveEpicSummary(await this.rt.resolveInitializedDir(), id);
  }
}
