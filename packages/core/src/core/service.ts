import type { AllowedTransitionOption } from '../domain/permissions.ts';
import { assertTicketIdMatchesPrefix } from '../domain/config-rules.ts';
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
import {
  CliOrcaAdapter,
  OrcaActorResolver,
  type ActorResolutionPort,
  type OrcaCliPort,
} from '../infra/actor.ts';
import { readEpic } from '../infra/epic-storage.ts';
import { CliGitAdapter, type GitPort } from '../infra/git.ts';
import { readAllTickets, readBacklogConfig, readTicket } from '../infra/storage.ts';
import {
  assertBacklogInitialized,
  resolveBacklogLocations,
  type BacklogLocations,
} from '../infra/worktree.ts';
import { runMigrations } from '../migrations/runner.ts';
import type { MigrateOptions, MigrateSummary } from '../migrations/types.ts';
import type { BoardSummary } from './board.ts';
import { runBacklogCheck, type CheckResult } from './check.ts';
import * as epicOps from './epic-ops.ts';
import {
  createSystemActorContext,
  persistGithubConfig,
  persistTicketGithubRefs,
} from './github-refs.ts';
import { runInitBacklog } from './init-backlog.ts';
import type { BacklogInitOptions } from './init-config.ts';
import {
  applyLogToTicket,
  applyPlanToTicket,
  applyReportToTicket,
  applyTaskToTicket,
  assertShortcutStatus,
  resolvePlanSubmitTarget,
} from './mutations.ts';
import {
  executeAssignTicket,
  executeCreateTicket,
  executeEditTicket,
  executeMoveTicket,
  executeProposeTicket,
  runWithLockedBacklog,
  saveAndCommitTicketOp,
} from './service-ops.ts';
import {
  queryAllowedTransitions,
  queryBoardSummary,
  queryFilteredTickets,
  resolveServiceWhoami,
} from './service-queries.ts';
import type * as st from './service-types.ts';

export { createSystemActorContext };
export type BacklogServiceOptions = st.BacklogServiceOptions;

/**
 * Núcleo único de lectura y escritura sobre el backlog de tickets (`@loomwork/core`).
 */
export class BacklogService {
  private readonly options: st.BacklogServiceOptions;
  private readonly cwd: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly orca: OrcaCliPort;
  private readonly actorResolver: ActorResolutionPort;
  private readonly git: GitPort;
  private readonly now: () => Date;

  constructor(options: st.BacklogServiceOptions = {}) {
    this.options = options;
    this.env = options.env ?? process.env;
    this.cwd = options.cwd ?? this.env.INIT_CWD ?? process.cwd();
    this.orca = options.orca ?? new CliOrcaAdapter(this.env);
    this.actorResolver =
      options.actorResolver ?? new OrcaActorResolver({ env: this.env, orca: this.orca });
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

  async resolveLocations(): Promise<BacklogLocations> {
    if (this.options.backlogDir) {
      return {
        mainWorktreeDir: this.options.mainWorktreeDir ?? this.cwd,
        backlogDir: this.options.backlogDir,
        currentWorktreeDir: this.cwd,
      };
    }
    return resolveBacklogLocations(this.cwd);
  }

  private async resolveInitializedDir(): Promise<string> {
    const locations = await this.resolveLocations();
    assertBacklogInitialized(locations.backlogDir, locations.mainWorktreeDir);
    return locations.backlogDir;
  }

  private async resolveActorForTickets(
    tickets: readonly TicketFrontmatter[],
  ): Promise<ActorContext> {
    return this.options.actorOverride ?? this.actorResolver.resolveActor(tickets);
  }

  private async commitAndPush(backlogDir: string, paths: readonly string[], message: string) {
    const commitResult = await this.git.commit({ backlogDir, paths, message });
    const pushResult = await this.git.triggerPush({
      backlogDir,
      disablePush: this.options.disablePush,
    });
    return {
      commitSha: commitResult.sha,
      pushStarted: pushResult.started,
      retriedPendingPush: pushResult.retriedPending,
    };
  }

  private readonly commitFn = (backlogDir: string, paths: readonly string[], message: string) =>
    this.commitAndPush(backlogDir, paths, message);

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

  async listTicketsFull(): Promise<Ticket[]> {
    return readAllTickets(await this.resolveInitializedDir());
  }

  async whoami(): Promise<ActorContext> {
    const locations = await this.resolveLocations();
    return resolveServiceWhoami(
      locations.backlogDir,
      this.options.actorOverride,
      this.actorResolver,
    );
  }

  async list(filter: st.ListTicketsFilter = {}): Promise<TicketFrontmatter[]> {
    return queryFilteredTickets(await this.resolveInitializedDir(), filter, (tickets) =>
      this.resolveActorForTickets(tickets),
    );
  }

  async show(id: TicketId): Promise<Ticket> {
    const backlogDir = await this.resolveInitializedDir();
    assertTicketIdMatchesPrefix(id, (await readBacklogConfig(backlogDir)).project.ticketPrefix);
    return readTicket(backlogDir, id);
  }

  async board(phaseFilter?: TicketPhase): Promise<BoardSummary> {
    return queryBoardSummary(await this.resolveInitializedDir(), phaseFilter);
  }

  async check(): Promise<CheckResult> {
    return runBacklogCheck(await this.resolveInitializedDir());
  }

  async allowedTransitions(id: TicketId): Promise<readonly AllowedTransitionOption[]> {
    return queryAllowedTransitions(await this.resolveInitializedDir(), id, (tickets) =>
      this.resolveActorForTickets(tickets),
    );
  }

  private async withLockedBacklog<T>(
    owner: string,
    fn: (ctx: st.LockedBacklogContext) => Promise<T>,
  ): Promise<T> {
    return runWithLockedBacklog(
      await this.resolveInitializedDir(),
      owner,
      this.options.lockOptions,
      (tickets) => this.resolveActorForTickets(tickets),
      this.now,
      fn,
    );
  }

  create(input: st.CreateTicketInput): Promise<st.MutationResult> {
    return this.withLockedBacklog('create', (ctx) =>
      executeCreateTicket(ctx, input, this.commitFn),
    );
  }

  propose(input: st.ProposeTicketInput): Promise<st.MutationResult> {
    return this.withLockedBacklog('propose', (ctx) =>
      executeProposeTicket(ctx, input, this.commitFn),
    );
  }

  private mutateTicket(
    lockOwner: string,
    id: TicketId,
    fn: (
      ticket: Ticket,
      ctx: st.LockedBacklogContext,
    ) => Promise<st.MutationResult> | st.MutationResult,
  ): Promise<st.MutationResult> {
    return this.withLockedBacklog(lockOwner, async (ctx) =>
      fn(await readTicket(ctx.backlogDir, id), ctx),
    );
  }

  edit(id: TicketId, patch: st.EditTicketInput): Promise<st.MutationResult> {
    return this.mutateTicket('edit', id, (ticket, ctx) =>
      executeEditTicket(ticket, ctx, patch, this.commitFn),
    );
  }

  assign(
    id: TicketId,
    dispatchId: string,
    explicitSessionId?: string | null,
  ): Promise<st.MutationResult> {
    return this.mutateTicket('assign', id, (ticket, ctx) =>
      executeAssignTicket(ticket, ctx, this.orca, dispatchId, explicitSessionId, this.commitFn),
    );
  }

  move(
    id: TicketId,
    toStatus: TicketStatus,
    options: st.MoveTicketOptions = {},
  ): Promise<st.MutationResult> {
    return this.mutateTicket(`move:${toStatus}`, id, (ticket, ctx) =>
      executeMoveTicket(ticket, ctx, toStatus, options, this.commitFn),
    );
  }

  private async assertStatusAndMove(
    id: TicketId,
    expected: TicketStatus,
    shortcut: string,
    to: TicketStatus,
    options: st.MoveTicketOptions = {},
  ): Promise<st.MutationResult> {
    assertShortcutStatus((await this.show(id)).frontmatter, expected, shortcut);
    return this.move(id, to, options);
  }

  approve(id: TicketId): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'proposed', 'approve', 'backlog');
  }
  reject(id: TicketId, reason: string): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'proposed', 'reject', 'discarded', { reason });
  }
  start(id: TicketId, options: { branch?: string } = {}): Promise<st.MutationResult> {
    return this.assertStatusAndMove(id, 'ready', 'start', 'planning', options);
  }
  async planSubmit(id: TicketId): Promise<st.MutationResult> {
    return this.move(id, resolvePlanSubmitTarget((await this.show(id)).frontmatter));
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
      saveAndCommitTicketOp(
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
      (t, a, ts) => applyPlanToTicket(t, content, a, ts),
      'plan',
    );
  }
  task(id: TicketId, taskId: string, options: { done: boolean }): Promise<st.MutationResult> {
    const label = options.done ? 'hecha' : 'pendiente';
    return this.updateSection(
      'task',
      id,
      (t, a, ts) => applyTaskToTicket(t, taskId, options.done, a, ts),
      `tarea ${taskId} ${label}`,
    );
  }
  log(id: TicketId, text: string): Promise<st.MutationResult> {
    return this.updateSection('log', id, (t, a, ts) => applyLogToTicket(t, text, a, ts), 'log');
  }
  report(id: TicketId, content: string): Promise<st.MutationResult> {
    return this.updateSection(
      'report',
      id,
      (t, a, ts) => applyReportToTicket(t, content, a, ts),
      'report',
    );
  }
  comment(id: TicketId, text: string): Promise<st.MutationResult> {
    return this.log(id, text);
  }

  async saveGithubConfig(
    githubConfig: BacklogConfig['github'],
  ): Promise<st.SaveGithubConfigResult> {
    return this.withLockedBacklog('sync:config', async ({ backlogDir, actor }) =>
      persistGithubConfig(backlogDir, githubConfig, actor, this.commitFn),
    );
  }
  async saveTicketGithubRefs(
    updates: readonly st.TicketGithubRefUpdate[],
  ): Promise<st.SaveTicketGithubRefsResult> {
    if (updates.length === 0) {
      return { updatedIds: [], commitSha: null, pushStarted: false, retriedPendingPush: false };
    }
    return this.withLockedBacklog('sync:refs', async ({ backlogDir, actor }) =>
      persistTicketGithubRefs(backlogDir, updates, actor, this.commitFn),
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
    return this.withLockedBacklog('epic:create', (ctx) =>
      epicOps.executeCreateEpic(ctx, input, this.commitFn),
    );
  }
  editEpic(id: EpicId, patch: st.EditEpicInput): Promise<st.EpicMutationResult> {
    return this.mutateEpic('epic:edit', id, (epic, ctx) =>
      epicOps.executeEditEpic(epic, ctx, patch, this.commitFn),
    );
  }
  closeEpic(id: EpicId): Promise<st.EpicMutationResult> {
    return this.mutateEpic('epic:close', id, (epic, ctx) =>
      epicOps.executeCloseEpic(epic, ctx, this.commitFn),
    );
  }
  discardEpic(id: EpicId, reason: string): Promise<st.EpicMutationResult> {
    return this.mutateEpic('epic:discard', id, (epic, ctx) =>
      epicOps.executeDiscardEpic(epic, ctx, reason, this.commitFn),
    );
  }
  reopenEpic(id: EpicId, reason?: string): Promise<st.EpicMutationResult> {
    return this.mutateEpic('epic:reopen', id, (epic, ctx) =>
      epicOps.executeReopenEpic(epic, ctx, reason, this.commitFn),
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
