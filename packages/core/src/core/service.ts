import type { AllowedTransitionOption } from '../domain/permissions.ts';
import type { DorReport } from '../domain/readiness.ts';
import type { TestRunResult } from '../domain/test-runner.ts';
import type {
  ActorContext,
  BacklogConfig,
  Epic,
  EpicId,
  Ticket,
  TicketFrontmatter,
  TicketId,
  TicketPhase,
  TicketStatus,
} from '../domain/types.ts';
import * as actorInfra from '../infra/actor.ts';
import { readEpic } from '../infra/epic-storage.ts';
import { CliGitAdapter, type GitPort } from '../infra/git.ts';
import { readAllTickets, readBacklogConfig, readTicket } from '../infra/storage.ts';
import * as worktree from '../infra/worktree.ts';
import { runMigrations } from '../migrations/runner.ts';
import type { MigrateOptions, MigrateSummary } from '../migrations/types.ts';
import type { BoardSummary } from './board.ts';
import { runBacklogCheck, type CheckResult } from './check.ts';
import { executeConfigSet, getConfigValueAtPath } from './config-ops.ts';
import * as epicOps from './epic-ops.ts';
import * as ghRefs from './github-refs.ts';
import { runInitBacklog } from './init-backlog.ts';
import type { BacklogInitOptions } from './init-config.ts';
import * as mut from './mutations.ts';
import { runMutationImportWorkflow } from './mutation-import.ts';
import * as svcOps from './service-ops.ts';
import * as svcQueries from './service-queries.ts';
import type * as st from './service-types.ts';
import * as tddOps from './tdd-ops.ts';
import * as tddVerifyOps from './tdd-verify-ops.ts';
import * as testRunnerOps from './test-runner-ops.ts';

export { createSystemActorContext } from './github-refs.ts';
export type BacklogServiceOptions = st.BacklogServiceOptions;

/**
 * Núcleo único de lectura y escritura sobre el backlog de tickets (`@loomwork/core`).
 */
export class BacklogService {
  private readonly options: st.BacklogServiceOptions;
  private readonly cwd: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly orca: actorInfra.OrcaCliPort;
  private readonly actorResolver: actorInfra.ActorResolutionPort;
  private readonly git: GitPort;
  private readonly now: () => Date;

  constructor(options: st.BacklogServiceOptions = {}) {
    this.options = options;
    this.env = options.env ?? process.env;
    this.cwd = options.cwd ?? this.env.INIT_CWD ?? process.cwd();
    this.orca = options.orca ?? new actorInfra.CliOrcaAdapter(this.env);
    this.actorResolver = svcQueries.createServiceActorResolver(
      this.options,
      this.env,
      this.cwd,
      this.orca,
    );
    this.git = options.git ?? new CliGitAdapter(this.env);
    this.now = options.now ?? (() => new Date());
  }

  asActor(actor: ActorContext): BacklogService {
    return new BacklogService({ ...this.options, actorOverride: actor });
  }

  async getOriginUrl(): Promise<string | null> {
    if (!this.git.getOriginUrl) {
      return null;
    }
    const locations = await this.resolveLocations();
    return this.git.getOriginUrl(locations.mainWorktreeDir);
  }

  async resolveLocations(): Promise<worktree.BacklogLocations> {
    return svcQueries.resolveServiceLocations(
      this.cwd,
      this.options.backlogDir,
      this.options.mainWorktreeDir,
    );
  }

  private async resolveInitializedDir(): Promise<string> {
    const locations = await this.resolveLocations();
    worktree.assertBacklogInitialized(locations.backlogDir, locations.mainWorktreeDir);
    return locations.backlogDir;
  }

  private resolveActorForTickets(tickets: readonly TicketFrontmatter[]): Promise<ActorContext> {
    return svcQueries.resolveActorWithLocations(
      tickets,
      this.options.actorOverride,
      this.actorResolver,
      () => this.resolveLocations(),
    );
  }

  private get commitFn() {
    return svcQueries.createCommitFn(this.git, this.options.disablePush);
  }

  async init(options: BacklogInitOptions = {}): Promise<st.InitBacklogResult> {
    return runInitBacklog({
      init: options,
      locations: await this.resolveLocations(),
      git: this.git,
      disablePush: this.options.disablePush,
      lockOptions: this.options.lockOptions,
    });
  }

  async migrate(options: MigrateOptions = {}): Promise<MigrateSummary> {
    return runMigrations({
      cwd: this.cwd,
      mainWorktreeDir: this.options.mainWorktreeDir,
      env: this.env,
      disablePush: this.options.disablePush,
      lockOptions: this.options.lockOptions,
      migrate: options,
    });
  }

  async getConfig() {
    return readBacklogConfig(await this.resolveInitializedDir());
  }

  async configGet(key: string): Promise<st.ConfigGetResult> {
    return getConfigValueAtPath(await this.getConfig(), key);
  }
  configSet(key: string, value: unknown): Promise<st.ConfigSetResult> {
    return this.withLockedBacklog('config:set', (c) =>
      executeConfigSet(c, key, value, this.commitFn),
    );
  }

  async listTicketsFull(): Promise<Ticket[]> {
    return readAllTickets(await this.resolveInitializedDir());
  }

  async whoami(): Promise<ActorContext> {
    const loc = await this.resolveLocations();
    return svcQueries.resolveServiceWhoami(
      loc.backlogDir,
      this.options.actorOverride,
      this.actorResolver,
      {
        currentWorktreeDir: loc.currentWorktreeDir,
        mainWorktreeDir: loc.mainWorktreeDir,
      },
    );
  }
  async list(filter: st.ListTicketsFilter = {}): Promise<TicketFrontmatter[]> {
    return svcQueries.queryFilteredTickets(await this.resolveInitializedDir(), filter, (t) =>
      this.resolveActorForTickets(t),
    );
  }
  async show(id: TicketId): Promise<Ticket> {
    return svcQueries.queryShowTicket(await this.resolveInitializedDir(), id);
  }
  async board(phaseFilter?: TicketPhase): Promise<BoardSummary> {
    return svcQueries.queryBoardSummary(await this.resolveInitializedDir(), phaseFilter);
  }
  async dor(id: TicketId): Promise<DorReport> {
    return svcQueries.queryDorReport(await this.resolveInitializedDir(), id);
  }
  async check(): Promise<CheckResult> {
    return runBacklogCheck(await this.resolveInitializedDir());
  }
  async allowedTransitions(id: TicketId): Promise<readonly AllowedTransitionOption[]> {
    return svcQueries.queryAllowedTransitions(await this.resolveInitializedDir(), id, (t) =>
      this.resolveActorForTickets(t),
    );
  }

  private async withLockedBacklog<T>(
    owner: string,
    fn: (ctx: st.LockedBacklogContext) => Promise<T>,
  ): Promise<T> {
    return svcOps.runWithLockedBacklog(
      await this.resolveInitializedDir(),
      owner,
      this.options.lockOptions,
      (t) => this.resolveActorForTickets(t),
      this.now,
      fn,
    );
  }

  create(input: st.CreateTicketInput): Promise<st.MutationResult> {
    return this.withLockedBacklog('create', (ctx) =>
      svcOps.executeCreateTicket(ctx, input, this.commitFn),
    );
  }
  propose(input: st.ProposeTicketInput): Promise<st.MutationResult> {
    return this.withLockedBacklog('propose', (ctx) =>
      svcOps.executeProposeTicket(ctx, input, this.commitFn),
    );
  }

  private mutateTicket<TResult = st.MutationResult>(
    lockOwner: string,
    id: TicketId,
    fn: (ticket: Ticket, ctx: st.LockedBacklogContext) => Promise<TResult> | TResult,
  ): Promise<TResult> {
    return this.withLockedBacklog(lockOwner, async (ctx) =>
      fn(await readTicket(ctx.backlogDir, id), ctx),
    );
  }

  edit(id: TicketId, patch: st.EditTicketInput): Promise<st.MutationResult> {
    return this.mutateTicket('edit', id, (t, ctx) =>
      svcOps.executeEditTicket(t, ctx, patch, this.commitFn),
    );
  }

  assign(
    id: TicketId,
    dispatchId: string,
    explicitSessionId?: string | null,
    explicitWorktree?: string | null,
  ): Promise<st.MutationResult> {
    return this.mutateTicket('assign', id, (ticket, ctx) =>
      svcOps.executeAssignTicket(
        ticket,
        ctx,
        this.orca,
        dispatchId,
        explicitSessionId,
        explicitWorktree,
        this.commitFn,
      ),
    );
  }

  move(
    id: TicketId,
    toStatus: TicketStatus,
    options: st.MoveTicketOptions = {},
  ): Promise<st.MutationResult> {
    return this.mutateTicket(`move:${toStatus}`, id, async (ticket, ctx) =>
      svcOps.executeMoveTicket(
        ticket,
        ctx,
        toStatus,
        options,
        this.commitFn,
        toStatus === 'in-review'
          ? tddOps.resolveCodeWorktreeDir(await this.resolveLocations(), ticket.frontmatter)
          : undefined,
      ),
    );
  }

  private async assertStatusAndMove(
    id: TicketId,
    expected: TicketStatus,
    shortcut: string,
    to: TicketStatus,
    options: st.MoveTicketOptions = {},
  ): Promise<st.MutationResult> {
    mut.assertShortcutStatus((await this.show(id)).frontmatter, expected, shortcut);
    return this.move(id, to, options);
  }

  approve(id: TicketId): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'proposed', 'approve', 'backlog');
  }
  reject(id: TicketId, reason: string): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'proposed', 'reject', 'discarded', { reason });
  }
  start(
    id: TicketId,
    options: { branch?: string; force?: boolean } = {},
  ): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'ready', 'start', 'planning', options);
  }
  async planSubmit(id: TicketId): Promise<st.MutationResult> {
    return this.move(id, mut.resolvePlanSubmitTarget((await this.show(id)).frontmatter));
  }
  planApprove(id: TicketId): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'plan-review', 'plan-approve', 'in-progress');
  }
  planReject(id: TicketId, reason: string): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'plan-review', 'plan-reject', 'planning', { reason });
  }
  block(id: TicketId, reason: string): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'in-progress', 'block', 'blocked', { reason });
  }
  unblock(id: TicketId): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'blocked', 'unblock', 'in-progress');
  }
  review(id: TicketId, pr: number, branch?: string): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'in-progress', 'review', 'in-review', { pr, branch });
  }
  requestChanges(id: TicketId, reason: string): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'in-review', 'request-changes', 'in-progress', { reason });
  }
  discard(id: TicketId, reason: string): Promise<st.MutationResult> {
    return this.move(id, 'discarded', { reason });
  }

  private updateSection(
    owner: string,
    id: TicketId,
    mutate: (ticket: Ticket, actor: ActorContext, ts: string) => Ticket,
    verb: string,
  ): Promise<st.MutationResult> {
    return this.mutateTicket(owner, id, (ticket, { backlogDir, actor, timestamp }) =>
      svcOps.saveAndCommitTicketOp(
        backlogDir,
        mutate(ticket, actor, timestamp),
        `${id} ${verb} [${actor.actor}]`,
        this.commitFn,
      ),
    );
  }

  plan(id: TicketId, content: string): Promise<st.MutationResult> {
    return this.updateSection(
      'plan',
      id,
      (t, a, ts) => mut.applyPlanToTicket(t, content, a, ts),
      'plan',
    );
  }
  task(id: TicketId, taskId: string, options: { done: boolean }): Promise<st.MutationResult> {
    const label = options.done ? 'hecha' : 'pendiente';
    return this.updateSection(
      'task',
      id,
      (t, a, ts) => mut.applyTaskToTicket(t, taskId, options.done, a, ts),
      `tarea ${taskId} ${label}`,
    );
  }
  log(id: TicketId, text: string): Promise<st.MutationResult> {
    return this.updateSection('log', id, (t, a, ts) => mut.applyLogToTicket(t, text, a, ts), 'log');
  }
  report(id: TicketId, content: string): Promise<st.MutationResult> {
    return this.updateSection(
      'report',
      id,
      (t, a, ts) => mut.applyReportToTicket(t, content, a, ts),
      'report',
    );
  }
  comment(id: TicketId, text: string): Promise<st.MutationResult> {
    return this.log(id, text);
  }
  red(id: TicketId, options: st.RedTicketOptions = {}): Promise<st.MutationResult> {
    return tddOps.runRedWorkflow(this.tddHost, id, options);
  }
  private get tddHost(): testRunnerOps.TddWorkflowHost {
    return {
      mutateTicket: (owner, id, fn) => this.mutateTicket(owner, id, fn),
      resolveLocations: () => this.resolveLocations(),
      commitFn: this.commitFn,
      env: this.env,
    };
  }
  test(id: TicketId, options: st.TestTicketOptions = {}): Promise<TestRunResult> {
    return testRunnerOps.runTestWorkflow(this.tddHost, id, options);
  }
  verify(id: TicketId): Promise<st.VerifyContractResult> {
    return tddVerifyOps.runVerifyWorkflow(this.tddHost, id);
  }
  unlockTest(id: TicketId, options: st.UnlockTestOptions): Promise<st.MutationResult> {
    return this.mutateTicket('unlock-test', id, (t, ctx) =>
      tddOps.executeUnlockTestTicket(t, ctx, options, this.commitFn),
    );
  }
  importMutationReport(input: st.MutationImportInput): Promise<st.MutationImportResult> {
    return runMutationImportWorkflow(
      this.cwd,
      input,
      (owner, fn) => this.withLockedBacklog(owner, fn),
      this.commitFn,
    );
  }

  saveGithubConfig(githubConfig: BacklogConfig['github']): Promise<st.SaveGithubConfigResult> {
    return this.withLockedBacklog('sync:config', ({ backlogDir, actor }) =>
      ghRefs.persistGithubConfig(backlogDir, githubConfig, actor, this.commitFn),
    );
  }
  saveTicketGithubRefs(
    updates: readonly st.TicketGithubRefUpdate[],
  ): Promise<st.SaveTicketGithubRefsResult> {
    if (updates.length === 0) {
      return Promise.resolve(ghRefs.emptySaveTicketGithubRefsResult());
    }
    return this.withLockedBacklog('sync:refs', ({ backlogDir, actor }) =>
      ghRefs.persistTicketGithubRefs(backlogDir, updates, actor, this.commitFn),
    );
  }

  private mutateEpic(
    lockOwner: string,
    id: EpicId,
    fn: (epic: Epic, ctx: st.LockedBacklogContext) => Promise<st.EpicMutationResult>,
  ): Promise<st.EpicMutationResult> {
    epicOps.assertValidEpicId(id);
    return this.withLockedBacklog(lockOwner, async (ctx) =>
      fn(await readEpic(ctx.backlogDir, id), ctx),
    );
  }

  createEpic(input: st.CreateEpicInput): Promise<st.EpicMutationResult> {
    return this.withLockedBacklog('epic:create', (c) =>
      epicOps.executeCreateEpic(c, input, this.commitFn),
    );
  }
  editEpic(id: EpicId, patch: st.EditEpicInput): Promise<st.EpicMutationResult> {
    return this.mutateEpic('epic:edit', id, (e, c) =>
      epicOps.executeEditEpic(e, c, patch, this.commitFn),
    );
  }
  closeEpic(id: EpicId): Promise<st.EpicMutationResult> {
    return this.mutateEpic('epic:close', id, (e, c) =>
      epicOps.executeCloseEpic(e, c, this.commitFn),
    );
  }
  discardEpic(id: EpicId, reason: string): Promise<st.EpicMutationResult> {
    return this.mutateEpic('epic:discard', id, (e, c) =>
      epicOps.executeDiscardEpic(e, c, reason, this.commitFn),
    );
  }
  reopenEpic(id: EpicId, reason?: string): Promise<st.EpicMutationResult> {
    return this.mutateEpic('epic:reopen', id, (e, c) =>
      epicOps.executeReopenEpic(e, c, reason, this.commitFn),
    );
  }
  async listEpics(filter: st.ListEpicsFilter = {}): Promise<st.EpicListEntry[]> {
    return epicOps.queryEpicsList(await this.resolveInitializedDir(), filter, (t) =>
      this.resolveActorForTickets(t),
    );
  }
  async showEpic(id: EpicId): Promise<st.EpicDetail> {
    return epicOps.queryEpicDetail(await this.resolveInitializedDir(), id, (t) =>
      this.resolveActorForTickets(t),
    );
  }
  async resolveEpicSummary(id: EpicId): Promise<{ id: EpicId; title: string } | null> {
    return epicOps.resolveEpicSummary(await this.resolveInitializedDir(), id);
  }
}
