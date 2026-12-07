import { existsSync } from 'node:fs';
import { getAllowedTransitions, type AllowedTransitionOption } from '../domain/permissions.ts';
import { assertTicketIdMatchesPrefix, assertTicketMatchesConfig } from '../domain/config-rules.ts';
import { BacklogError } from '../domain/errors.ts';
import {
  PROPOSE_TYPES,
  type ActorContext,
  type BacklogConfig,
  type Ticket,
  type TicketFrontmatter,
  type TicketId,
  type TicketPhase,
  type TicketStatus,
} from '../domain/types.ts';
import {
  CliOrcaAdapter,
  OrcaActorResolver,
  resolveDispatchSessionId,
  type ActorResolutionPort,
  type OrcaCliPort,
} from '../infra/actor.ts';
import { CliGitAdapter, type GitPort } from '../infra/git.ts';
import { allocateNextTicketId } from '../infra/id-allocator.ts';
import { withBacklogLock } from '../infra/lock.ts';
import {
  readAllTickets,
  readBacklogConfig,
  readTicket,
  ticketRelativePath,
  writeTicket,
} from '../infra/storage.ts';
import {
  assertBacklogInitialized,
  resolveBacklogLocations,
  type BacklogLocations,
} from '../infra/worktree.ts';
import { runMigrations } from '../migrations/runner.ts';
import type { MigrateOptions, MigrateSummary } from '../migrations/types.ts';
import { buildBoardSummary, type BoardSummary } from './board.ts';
import { runBacklogCheck, type CheckResult } from './check.ts';
import { filterTickets } from './list-filter.ts';
import {
  createSystemActorContext,
  persistGithubConfig,
  persistTicketGithubRefs,
} from './github-refs.ts';
import { runInitBacklog } from './init-backlog.ts';
import type { BacklogInitOptions } from './init-config.ts';
import {
  applyAssignToTicket,
  applyCommentToTicket,
  applyEditToTicket,
  applyTransitionToTicket,
  assertShortcutStatus,
  buildCreatedTicket,
  buildProposedTicket,
  resolvePlanSubmitTarget,
} from './mutations.ts';
import type {
  BacklogServiceOptions,
  CreateTicketInput,
  LockedBacklogContext,
  EditTicketInput,
  InitBacklogResult,
  ListTicketsFilter,
  MoveTicketOptions,
  MutationResult,
  ProposeTicketInput,
  SaveGithubConfigResult,
  SaveTicketGithubRefsResult,
  TicketGithubRefUpdate,
} from './service-types.ts';

export { createSystemActorContext };
export type { BacklogServiceOptions };

/**
 * Núcleo único de lectura y escritura sobre el backlog de tickets (`@loomwork/core`).
 */
export class BacklogService {
  private readonly options: BacklogServiceOptions;
  private readonly cwd: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly orca: OrcaCliPort;
  private readonly actorResolver: ActorResolutionPort;
  private readonly git: GitPort;
  private readonly now: () => Date;

  constructor(options: BacklogServiceOptions = {}) {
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

  private async saveAndCommitTicket(
    backlogDir: string,
    ticket: Ticket,
    message: string,
    extraPaths: readonly string[] = [],
  ): Promise<MutationResult> {
    await writeTicket(backlogDir, ticket);
    const gitRes = await this.commitAndPush(
      backlogDir,
      [ticketRelativePath(ticket.frontmatter.id), ...extraPaths],
      message,
    );
    return { ticket, ...gitRes };
  }

  async init(options: BacklogInitOptions = {}): Promise<InitBacklogResult> {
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
    if (this.options.actorOverride) {
      return this.options.actorOverride;
    }
    const locations = await this.resolveLocations();
    const tickets = existsSync(locations.backlogDir)
      ? await readAllTickets(locations.backlogDir).catch(() => [])
      : [];
    return this.actorResolver.resolveActor(tickets.map((t) => t.frontmatter));
  }

  async list(filter: ListTicketsFilter = {}): Promise<TicketFrontmatter[]> {
    const backlogDir = await this.resolveInitializedDir();
    const tickets = (await readAllTickets(backlogDir)).map((t) => t.frontmatter);
    const actor = filter.mine ? await this.resolveActorForTickets(tickets) : null;

    return filterTickets(tickets, filter, actor);
  }

  async show(id: TicketId): Promise<Ticket> {
    const backlogDir = await this.resolveInitializedDir();
    assertTicketIdMatchesPrefix(id, (await readBacklogConfig(backlogDir)).project.ticketPrefix);
    return readTicket(backlogDir, id);
  }

  async board(phaseFilter?: TicketPhase): Promise<BoardSummary> {
    const backlogDir = await this.resolveInitializedDir();
    const [config, tickets] = await Promise.all([
      readBacklogConfig(backlogDir),
      readAllTickets(backlogDir),
    ]);
    return buildBoardSummary(
      tickets.map((t) => t.frontmatter),
      phaseFilter,
      config,
    );
  }

  async check(): Promise<CheckResult> {
    return runBacklogCheck(await this.resolveInitializedDir());
  }

  async allowedTransitions(id: TicketId): Promise<readonly AllowedTransitionOption[]> {
    const backlogDir = await this.resolveInitializedDir();
    const allTickets = await readAllTickets(backlogDir);
    const map = new Map(allTickets.map((t) => [t.frontmatter.id, t.frontmatter]));
    const ticket = map.get(id);
    if (!ticket) {
      throw new BacklogError('TICKET_NOT_FOUND', `No existe el ticket ${id} en el backlog.`);
    }
    const actor = await this.resolveActorForTickets([...map.values()]);
    return getAllowedTransitions(ticket, actor, map);
  }

  private async withLockedBacklog<T>(
    owner: string,
    fn: (ctx: LockedBacklogContext) => Promise<T>,
  ): Promise<T> {
    const backlogDir = await this.resolveInitializedDir();
    return withBacklogLock(
      backlogDir,
      async () => {
        const allTickets = await readAllTickets(backlogDir);
        const byId = new Map(allTickets.map((t) => [t.frontmatter.id, t.frontmatter]));
        const config = await readBacklogConfig(backlogDir);
        const actor = await this.resolveActorForTickets([...byId.values()]);
        return fn({ backlogDir, byId, config, actor, timestamp: this.now().toISOString() });
      },
      { ...this.options.lockOptions, owner },
    );
  }

  async create(input: CreateTicketInput): Promise<MutationResult> {
    return this.withLockedBacklog(
      'create',
      async ({ backlogDir, byId, config, actor, timestamp }) => {
        const id = await allocateNextTicketId(backlogDir, config.project.ticketPrefix);
        const ticket = buildCreatedTicket(id, input, actor, byId, timestamp);
        assertTicketMatchesConfig(ticket.frontmatter, config);
        return this.saveAndCommitTicket(
          backlogDir,
          ticket,
          `${id} crear "${ticket.frontmatter.title}" [${actor.actor}]`,
          ['next-id'],
        );
      },
    );
  }

  async propose(input: ProposeTicketInput): Promise<MutationResult> {
    if (!PROPOSE_TYPES.includes(input.type)) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Tipo inválido para propose: "${input.type}". Permitidos: ${PROPOSE_TYPES.join(', ')}.`,
      );
    }
    return this.withLockedBacklog(
      'propose',
      async ({ backlogDir, byId, config, actor, timestamp }) => {
        const id = await allocateNextTicketId(backlogDir, config.project.ticketPrefix);
        const ticket = buildProposedTicket(id, input, actor, byId, timestamp);
        assertTicketMatchesConfig(ticket.frontmatter, config);
        return this.saveAndCommitTicket(
          backlogDir,
          ticket,
          `${id} proponer desde ${input.parent} [${actor.actor}]`,
          ['next-id'],
        );
      },
    );
  }

  async edit(id: TicketId, patch: EditTicketInput): Promise<MutationResult> {
    return this.withLockedBacklog(
      'edit',
      async ({ backlogDir, byId, config, actor, timestamp }) => {
        const updated = applyEditToTicket(
          await readTicket(backlogDir, id),
          patch,
          actor,
          byId,
          timestamp,
        );
        if (patch.area !== undefined || patch.phase !== undefined) {
          assertTicketMatchesConfig(updated.frontmatter, config);
        }
        return this.saveAndCommitTicket(backlogDir, updated, `${id} editar ficha [${actor.actor}]`);
      },
    );
  }

  async assign(
    id: TicketId,
    dispatchId: string,
    explicitSessionId?: string | null,
  ): Promise<MutationResult> {
    return this.withLockedBacklog('assign', async ({ backlogDir, actor, timestamp }) => {
      const ticket = await readTicket(backlogDir, id);
      const sessionId = await resolveDispatchSessionId(this.orca, dispatchId, explicitSessionId);
      const updated = applyAssignToTicket(ticket, dispatchId, sessionId, actor, timestamp);
      return this.saveAndCommitTicket(
        backlogDir,
        updated,
        `${id} asignar ${dispatchId} [${actor.actor}]`,
      );
    });
  }

  async move(
    id: TicketId,
    toStatus: TicketStatus,
    options: MoveTicketOptions = {},
  ): Promise<MutationResult> {
    return this.withLockedBacklog(
      `move:${toStatus}`,
      async ({ backlogDir, byId, actor, timestamp }) => {
        const ticket = await readTicket(backlogDir, id);
        const { updated, fromStatus } = applyTransitionToTicket(
          ticket,
          toStatus,
          actor,
          byId,
          options,
          timestamp,
        );
        return this.saveAndCommitTicket(
          backlogDir,
          updated,
          `${id} ${fromStatus} → ${toStatus} [${actor.actor}]`,
        );
      },
    );
  }

  private async assertStatusAndMove(
    id: TicketId,
    expected: TicketStatus,
    shortcut: string,
    to: TicketStatus,
    options: MoveTicketOptions = {},
  ): Promise<MutationResult> {
    assertShortcutStatus((await this.show(id)).frontmatter, expected, shortcut);
    return this.move(id, to, options);
  }

  approve(id: TicketId): Promise<MutationResult> {
    return this.assertStatusAndMove(id, 'proposed', 'approve', 'backlog');
  }

  reject(id: TicketId, reason: string): Promise<MutationResult> {
    return this.assertStatusAndMove(id, 'proposed', 'reject', 'discarded', { reason });
  }

  start(id: TicketId, options: { branch?: string } = {}): Promise<MutationResult> {
    return this.assertStatusAndMove(id, 'ready', 'start', 'planning', options);
  }

  async planSubmit(id: TicketId): Promise<MutationResult> {
    const ticket = await this.show(id);
    return this.move(id, resolvePlanSubmitTarget(ticket.frontmatter));
  }

  planApprove(id: TicketId): Promise<MutationResult> {
    return this.assertStatusAndMove(id, 'plan-review', 'plan-approve', 'in-progress');
  }

  planReject(id: TicketId, reason: string): Promise<MutationResult> {
    return this.assertStatusAndMove(id, 'plan-review', 'plan-reject', 'planning', { reason });
  }

  block(id: TicketId, reason: string): Promise<MutationResult> {
    return this.assertStatusAndMove(id, 'in-progress', 'block', 'blocked', { reason });
  }

  unblock(id: TicketId): Promise<MutationResult> {
    return this.assertStatusAndMove(id, 'blocked', 'unblock', 'in-progress');
  }

  review(id: TicketId, pr: number, branch?: string): Promise<MutationResult> {
    return this.assertStatusAndMove(id, 'in-progress', 'review', 'in-review', { pr, branch });
  }

  requestChanges(id: TicketId, reason: string): Promise<MutationResult> {
    return this.assertStatusAndMove(id, 'in-review', 'request-changes', 'in-progress', { reason });
  }

  discard(id: TicketId, reason: string): Promise<MutationResult> {
    return this.move(id, 'discarded', { reason });
  }

  async comment(id: TicketId, text: string): Promise<MutationResult> {
    return this.withLockedBacklog('comment', async ({ backlogDir, actor, timestamp }) => {
      const ticket = await readTicket(backlogDir, id);
      const updated = applyCommentToTicket(ticket, text, actor, timestamp);
      return this.saveAndCommitTicket(backlogDir, updated, `${id} comentario [${actor.actor}]`);
    });
  }

  async saveGithubConfig(githubConfig: BacklogConfig['github']): Promise<SaveGithubConfigResult> {
    return this.withLockedBacklog('sync:config', async ({ backlogDir, actor }) =>
      persistGithubConfig(backlogDir, githubConfig, actor, (dir, paths, msg) =>
        this.commitAndPush(dir, paths, msg),
      ),
    );
  }

  async saveTicketGithubRefs(
    updates: readonly TicketGithubRefUpdate[],
  ): Promise<SaveTicketGithubRefsResult> {
    if (updates.length === 0) {
      return { updatedIds: [], commitSha: null, pushStarted: false, retriedPendingPush: false };
    }
    return this.withLockedBacklog('sync:refs', async ({ backlogDir, actor }) =>
      persistTicketGithubRefs(backlogDir, updates, actor, (dir, paths, msg) =>
        this.commitAndPush(dir, paths, msg),
      ),
    );
  }
}
