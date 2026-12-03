import { existsSync } from 'node:fs';
import {
  getAllowedTransitions,
  isTicketOwnedByActor,
  type AllowedTransitionOption,
} from '../domain/permissions.ts';
import { BacklogError } from '../domain/errors.ts';
import {
  PROPOSE_TYPES,
  type ActorContext,
  type Ticket,
  type TicketFrontmatter,
  type TicketId,
  type TicketPhase,
  type TicketStatus,
} from '../domain/types.ts';
import {
  CliOrcaAdapter,
  OrcaActorResolver,
  type ActorResolutionPort,
  type OrcaCliPort,
} from '../infra/actor.ts';
import { CliGitAdapter, type GitPort } from '../infra/git.ts';
import { allocateNextTicketId } from '../infra/id-allocator.ts';
import { withBacklogLock, type LockOptions } from '../infra/lock.ts';
import {
  ensureBaseFiles,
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
import { buildBoardSummary, type BoardSummary } from './board.ts';
import { runBacklogCheck, type CheckResult } from './check.ts';
import { DEFAULT_BACKLOG_CONFIG, DEFAULT_BACKLOG_README } from './init-config.ts';
import {
  applyAssignToTicket,
  applyCommentToTicket,
  applyEditToTicket,
  applyTransitionToTicket,
  buildCreatedTicket,
  buildProposedTicket,
} from './mutations.ts';
import type {
  CreateTicketInput,
  EditTicketInput,
  InitBacklogResult,
  ListTicketsFilter,
  MoveTicketOptions,
  MutationResult,
  ProposeTicketInput,
} from './service-types.ts';

export interface BacklogServiceOptions {
  cwd?: string;
  backlogDir?: string;
  mainWorktreeDir?: string;
  env?: NodeJS.ProcessEnv;
  actorResolver?: ActorResolutionPort;
  actorOverride?: ActorContext;
  orca?: OrcaCliPort;
  git?: GitPort;
  disablePush?: boolean;
  lockOptions?: LockOptions;
  now?: () => Date;
}

/**
 * Núcleo único de lectura y escritura sobre el backlog de tickets (`@fivold/backlog`).
 */
export class BacklogService {
  private readonly cwd: string;
  private readonly explicitBacklogDir?: string;
  private readonly explicitMainWorktreeDir?: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly orca: OrcaCliPort;
  private readonly actorResolver: ActorResolutionPort;
  private readonly actorOverride?: ActorContext;
  private readonly git: GitPort;
  private readonly disablePush?: boolean;
  private readonly lockOptions?: LockOptions;
  private readonly now: () => Date;

  constructor(options: BacklogServiceOptions = {}) {
    this.env = options.env ?? process.env;
    this.cwd = options.cwd ?? this.env.INIT_CWD ?? process.cwd();
    this.explicitBacklogDir = options.backlogDir;
    this.explicitMainWorktreeDir = options.mainWorktreeDir;
    this.orca = options.orca ?? new CliOrcaAdapter(this.env);
    this.actorResolver =
      options.actorResolver ?? new OrcaActorResolver({ env: this.env, orca: this.orca });
    this.actorOverride = options.actorOverride;
    this.git = options.git ?? new CliGitAdapter(this.env);
    this.disablePush = options.disablePush;
    this.lockOptions = options.lockOptions;
    this.now = options.now ?? (() => new Date());
  }

  async resolveLocations(): Promise<BacklogLocations> {
    if (this.explicitBacklogDir) {
      return {
        mainWorktreeDir: this.explicitMainWorktreeDir ?? this.cwd,
        backlogDir: this.explicitBacklogDir,
        currentWorktreeDir: this.cwd,
      };
    }
    return resolveBacklogLocations(this.cwd);
  }

  private async resolveInitializedDir(): Promise<string> {
    const locations = await this.resolveLocations();
    assertBacklogInitialized(locations.backlogDir);
    return locations.backlogDir;
  }

  private async resolveActorForTickets(
    tickets: readonly TicketFrontmatter[],
  ): Promise<ActorContext> {
    return this.actorOverride ?? this.actorResolver.resolveActor(tickets);
  }

  private async commitAndPush(
    backlogDir: string,
    paths: readonly string[],
    message: string,
  ): Promise<{ commitSha: string | null; pushStarted: boolean; retriedPendingPush: boolean }> {
    const commitResult = await this.git.commit({ backlogDir, paths, message });
    const pushResult = await this.git.triggerPush({ backlogDir, disablePush: this.disablePush });
    return {
      commitSha: commitResult.sha,
      pushStarted: pushResult.started,
      retriedPendingPush: pushResult.retriedPending,
    };
  }

  async init(): Promise<InitBacklogResult> {
    const locations = await this.resolveLocations();
    const { createdWorktree, createdBranch } = await this.git.ensureWorktree({
      mainWorktreeDir: locations.mainWorktreeDir,
      backlogDir: locations.backlogDir,
    });

    return withBacklogLock(
      locations.backlogDir,
      async () => {
        const createdFiles = await ensureBaseFiles(locations.backlogDir, {
          config: DEFAULT_BACKLOG_CONFIG,
          readme: DEFAULT_BACKLOG_README,
        });
        let commitSha: string | null = null;
        if (createdFiles.length > 0) {
          const commitRes = await this.git.commit({
            backlogDir: locations.backlogDir,
            paths: createdFiles,
            message: 'inicializar rama y configuración del backlog',
          });
          commitSha = commitRes.sha;
        }
        await this.git.triggerPush({
          backlogDir: locations.backlogDir,
          disablePush: this.disablePush,
        });
        return {
          backlogDir: locations.backlogDir,
          mainWorktreeDir: locations.mainWorktreeDir,
          createdWorktree,
          createdBranch,
          createdFiles,
          commitSha,
          alreadyInitialized: !createdWorktree && !createdBranch && createdFiles.length === 0,
        };
      },
      { ...this.lockOptions, owner: 'init' },
    );
  }

  async getConfig() {
    return readBacklogConfig(await this.resolveInitializedDir());
  }

  async whoami(): Promise<ActorContext> {
    if (this.actorOverride) {
      return this.actorOverride;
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

    return tickets.filter((ticket) => {
      if (filter.phase !== undefined && ticket.phase !== filter.phase) return false;
      if (filter.status !== undefined && ticket.status !== filter.status) return false;
      if (filter.agent !== undefined && ticket.agent !== filter.agent) return false;
      if (filter.area !== undefined && !ticket.area.includes(filter.area)) return false;
      if (filter.mine && actor) {
        return actor.role === 'worker'
          ? isTicketOwnedByActor(ticket, actor)
          : ticket.agent === actor.actor;
      }
      return true;
    });
  }

  async show(id: TicketId): Promise<Ticket> {
    return readTicket(await this.resolveInitializedDir(), id);
  }

  async board(phaseFilter?: TicketPhase): Promise<BoardSummary> {
    const backlogDir = await this.resolveInitializedDir();
    const tickets = (await readAllTickets(backlogDir)).map((t) => t.frontmatter);
    return buildBoardSummary(tickets, phaseFilter);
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
    fn: (ctx: {
      backlogDir: string;
      byId: ReadonlyMap<TicketId, TicketFrontmatter>;
      actor: ActorContext;
      timestamp: string;
    }) => Promise<T>,
  ): Promise<T> {
    const backlogDir = await this.resolveInitializedDir();
    return withBacklogLock(
      backlogDir,
      async () => {
        const allTickets = await readAllTickets(backlogDir);
        const byId = new Map(allTickets.map((t) => [t.frontmatter.id, t.frontmatter]));
        const actor = await this.resolveActorForTickets([...byId.values()]);
        return fn({ backlogDir, byId, actor, timestamp: this.now().toISOString() });
      },
      { ...this.lockOptions, owner },
    );
  }

  async create(input: CreateTicketInput): Promise<MutationResult> {
    return this.withLockedBacklog('create', async ({ backlogDir, byId, actor, timestamp }) => {
      const id = await allocateNextTicketId(backlogDir);
      const ticket = buildCreatedTicket(id, input, actor, byId, timestamp);
      await writeTicket(backlogDir, ticket);
      const gitRes = await this.commitAndPush(
        backlogDir,
        [ticketRelativePath(id), 'next-id'],
        `${id} crear "${ticket.frontmatter.title}" [${actor.actor}]`,
      );
      return { ticket, ...gitRes };
    });
  }

  async propose(input: ProposeTicketInput): Promise<MutationResult> {
    if (!PROPOSE_TYPES.includes(input.type)) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Tipo inválido para propose: "${input.type}". Permitidos: ${PROPOSE_TYPES.join(', ')}.`,
      );
    }
    return this.withLockedBacklog('propose', async ({ backlogDir, byId, actor, timestamp }) => {
      const id = await allocateNextTicketId(backlogDir);
      const ticket = buildProposedTicket(id, input, actor, byId, timestamp);
      await writeTicket(backlogDir, ticket);
      const gitRes = await this.commitAndPush(
        backlogDir,
        [ticketRelativePath(id), 'next-id'],
        `${id} proponer desde ${input.parent} [${actor.actor}]`,
      );
      return { ticket, ...gitRes };
    });
  }

  async edit(id: TicketId, patch: EditTicketInput): Promise<MutationResult> {
    return this.withLockedBacklog('edit', async ({ backlogDir, byId, actor, timestamp }) => {
      const updated = applyEditToTicket(
        await readTicket(backlogDir, id),
        patch,
        actor,
        byId,
        timestamp,
      );
      await writeTicket(backlogDir, updated);
      const gitRes = await this.commitAndPush(
        backlogDir,
        [ticketRelativePath(id)],
        `${id} editar ficha [${actor.actor}]`,
      );
      return { ticket: updated, ...gitRes };
    });
  }

  async assign(
    id: TicketId,
    dispatchId: string,
    explicitSessionId?: string | null,
  ): Promise<MutationResult> {
    return this.withLockedBacklog('assign', async ({ backlogDir, actor, timestamp }) => {
      const ticket = await readTicket(backlogDir, id);
      let sessionId: string | null = explicitSessionId ?? null;
      if (sessionId === null && this.orca.isAvailable()) {
        const detail = await this.orca.showWorker(dispatchId);
        if (!detail) {
          throw new BacklogError(
            'ACTOR_RESOLUTION_FAILED',
            `No se encontró el dispatch "${dispatchId}" en Orca (worker-show).`,
          );
        }
        sessionId = detail.sessionId;
      }
      const updated = applyAssignToTicket(ticket, dispatchId, sessionId, actor, timestamp);
      await writeTicket(backlogDir, updated);
      const gitRes = await this.commitAndPush(
        backlogDir,
        [ticketRelativePath(id)],
        `${id} asignar ${dispatchId} [${actor.actor}]`,
      );
      return { ticket: updated, ...gitRes };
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
        await writeTicket(backlogDir, updated);
        const gitRes = await this.commitAndPush(
          backlogDir,
          [ticketRelativePath(id)],
          `${id} ${fromStatus} → ${toStatus} [${actor.actor}]`,
        );
        return { ticket: updated, ...gitRes };
      },
    );
  }

  private async assertCurrentStatus(
    id: TicketId,
    expected: TicketStatus,
    shortcut: string,
  ): Promise<void> {
    const ticket = await this.show(id);
    if (ticket.frontmatter.status !== expected) {
      throw new BacklogError(
        'INVALID_TRANSITION',
        `El atajo "${shortcut}" exige que ${id} esté en estado "${expected}" (estado actual: "${ticket.frontmatter.status}").`,
      );
    }
  }

  async approve(id: TicketId): Promise<MutationResult> {
    await this.assertCurrentStatus(id, 'propuesta', 'approve');
    return this.move(id, 'backlog');
  }

  async reject(id: TicketId, reason: string): Promise<MutationResult> {
    await this.assertCurrentStatus(id, 'propuesta', 'reject');
    return this.move(id, 'descartado', { reason });
  }

  async start(id: TicketId, options: { branch?: string } = {}): Promise<MutationResult> {
    await this.assertCurrentStatus(id, 'listo', 'start');
    return this.move(id, 'en-curso', options);
  }

  async block(id: TicketId, reason: string): Promise<MutationResult> {
    await this.assertCurrentStatus(id, 'en-curso', 'block');
    return this.move(id, 'bloqueado', { reason });
  }

  async unblock(id: TicketId): Promise<MutationResult> {
    await this.assertCurrentStatus(id, 'bloqueado', 'unblock');
    return this.move(id, 'en-curso');
  }

  async review(id: TicketId, pr: number, branch?: string): Promise<MutationResult> {
    await this.assertCurrentStatus(id, 'en-curso', 'review');
    return this.move(id, 'en-revision', { pr, branch });
  }

  async requestChanges(id: TicketId, reason: string): Promise<MutationResult> {
    await this.assertCurrentStatus(id, 'en-revision', 'request-changes');
    return this.move(id, 'en-curso', { reason });
  }

  async discard(id: TicketId, reason: string): Promise<MutationResult> {
    return this.move(id, 'descartado', { reason });
  }

  async comment(id: TicketId, text: string): Promise<MutationResult> {
    return this.withLockedBacklog('comment', async ({ backlogDir, actor, timestamp }) => {
      const ticket = await readTicket(backlogDir, id);
      const updated = applyCommentToTicket(ticket, text, actor, timestamp);
      await writeTicket(backlogDir, updated);
      const gitRes = await this.commitAndPush(
        backlogDir,
        [ticketRelativePath(id)],
        `${id} comentario [${actor.actor}]`,
      );
      return { ticket: updated, ...gitRes };
    });
  }
}
