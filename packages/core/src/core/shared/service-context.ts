import {
  BacklogError,
  EPIC_ID_REGEX,
  type ActorContext,
  type Epic,
  type EpicId,
  type Ticket,
  type TicketFrontmatter,
  type TicketId,
} from '../../domain/index.ts';
import {
  CliGitAdapter,
  CliOrcaAdapter,
  OrcaActorResolver,
  assertBacklogInitialized,
  readAllEpics,
  readAllTickets,
  readBacklogConfig,
  readEpic,
  readTicket,
  resolveBacklogLocations,
  ticketRelativePath,
  withBacklogLock,
  writeTicket,
  type ActorResolutionContext,
  type ActorResolutionPort,
  type BacklogLocations,
  type GitPort,
  type LockOptions,
  type OrcaCliPort,
} from '../../infra/index.ts';
import type {
  BacklogServiceOptions,
  EpicMutationResult,
  LockedBacklogContext,
  MutationResult,
} from './service-types.ts';

export type CommitAndPushFn = (
  backlogDir: string,
  paths: readonly string[],
  message: string,
) => Promise<{ commitSha: string | null; pushStarted: boolean; retriedPendingPush: boolean }>;

export interface ServiceRuntime {
  readonly options: BacklogServiceOptions;
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly orca: OrcaCliPort;
  readonly actorResolver: ActorResolutionPort;
  readonly git: GitPort;
  readonly now: () => Date;
  readonly commitFn: CommitAndPushFn;
  resolveLocations(): Promise<BacklogLocations>;
  resolveInitializedDir(): Promise<string>;
  resolveActorForTickets(
    tickets: readonly TicketFrontmatter[],
    context?: ActorResolutionContext,
  ): Promise<ActorContext>;
  withLockedBacklog<T>(owner: string, fn: (ctx: LockedBacklogContext) => Promise<T>): Promise<T>;
  mutateTicket<TResult = MutationResult>(
    lockOwner: string,
    id: TicketId,
    fn: (ticket: Ticket, ctx: LockedBacklogContext) => Promise<TResult> | TResult,
  ): Promise<TResult>;
  mutateEpic(
    lockOwner: string,
    id: EpicId,
    fn: (epic: Epic, ctx: LockedBacklogContext) => Promise<EpicMutationResult>,
  ): Promise<EpicMutationResult>;
}

export function runWithLockedBacklog<T>(
  backlogDir: string,
  owner: string,
  lockOptions: LockOptions | undefined,
  resolveActor: (tickets: readonly TicketFrontmatter[]) => Promise<ActorContext>,
  now: () => Date,
  fn: (ctx: LockedBacklogContext) => Promise<T>,
): Promise<T> {
  return withBacklogLock(
    backlogDir,
    async () => {
      const [allTickets, allEpics, config] = await Promise.all([
        readAllTickets(backlogDir),
        readAllEpics(backlogDir),
        readBacklogConfig(backlogDir),
      ]);
      const byId = new Map(allTickets.map((t) => [t.frontmatter.id, t.frontmatter]));
      const epicsById = new Map(allEpics.map((e) => [e.frontmatter.id, e.frontmatter]));
      const actor = await resolveActor([...byId.values()]);
      return fn({ backlogDir, byId, epicsById, config, actor, timestamp: now().toISOString() });
    },
    { ...lockOptions, owner },
  );
}

export async function saveAndCommitTicketOp(
  backlogDir: string,
  ticket: Ticket,
  message: string,
  commitAndPush: CommitAndPushFn,
  extraPaths: readonly string[] = [],
): Promise<MutationResult> {
  await writeTicket(backlogDir, ticket);
  const gitRes = await commitAndPush(
    backlogDir,
    [ticketRelativePath(ticket.frontmatter.id), ...extraPaths],
    message,
  );
  return { ticket, ...gitRes };
}

export function createCommitFn(git: GitPort, disablePush?: boolean): CommitAndPushFn {
  return async (backlogDir, paths, message) => {
    const commitResult = await git.commit({ backlogDir, paths, message });
    const pushResult = await git.triggerPush({ backlogDir, disablePush });
    return {
      commitSha: commitResult.sha,
      pushStarted: pushResult.started,
      retriedPendingPush: pushResult.retriedPending,
    };
  };
}

export function createServiceRuntime(options: BacklogServiceOptions = {}): ServiceRuntime {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? env.INIT_CWD ?? process.cwd();
  const orca = options.orca ?? new CliOrcaAdapter(env);
  const actorResolver =
    options.actorResolver ??
    new OrcaActorResolver({ env, orca, cwd, mainWorktreeDir: options.mainWorktreeDir });
  const git = options.git ?? new CliGitAdapter(env);
  const now = options.now ?? (() => new Date());
  const commitFn = createCommitFn(git, options.disablePush);

  const resolveLocations = (): Promise<BacklogLocations> => {
    if (options.backlogDir) {
      return Promise.resolve({
        mainWorktreeDir: options.mainWorktreeDir ?? cwd,
        backlogDir: options.backlogDir,
        currentWorktreeDir: cwd,
      });
    }
    return resolveBacklogLocations(cwd);
  };

  const resolveInitializedDir = async (): Promise<string> => {
    const locations = await resolveLocations();
    assertBacklogInitialized(locations.backlogDir, locations.mainWorktreeDir);
    return locations.backlogDir;
  };

  const resolveActorForTickets = async (
    tickets: readonly TicketFrontmatter[],
    context?: ActorResolutionContext,
  ): Promise<ActorContext> => {
    if (options.actorOverride) {
      return options.actorOverride;
    }
    if (context) {
      return actorResolver.resolveActor(tickets, context);
    }
    const locations = await resolveLocations().catch(() => null);
    const config = locations
      ? await readBacklogConfig(locations.backlogDir).catch(() => null)
      : null;
    return actorResolver.resolveActor(tickets, {
      currentWorktreeDir: locations?.currentWorktreeDir,
      mainWorktreeDir: locations?.mainWorktreeDir,
      roster: config?.roster ?? null,
    });
  };

  const withLockedBacklog = async <T>(
    owner: string,
    fn: (ctx: LockedBacklogContext) => Promise<T>,
  ): Promise<T> =>
    runWithLockedBacklog(
      await resolveInitializedDir(),
      owner,
      options.lockOptions,
      (tickets) => resolveActorForTickets(tickets),
      now,
      fn,
    );

  const mutateTicket = <TResult = MutationResult>(
    lockOwner: string,
    id: TicketId,
    fn: (ticket: Ticket, ctx: LockedBacklogContext) => Promise<TResult> | TResult,
  ): Promise<TResult> =>
    withLockedBacklog(lockOwner, async (ctx) => fn(await readTicket(ctx.backlogDir, id), ctx));

  const mutateEpic = (
    lockOwner: string,
    id: EpicId,
    fn: (epic: Epic, ctx: LockedBacklogContext) => Promise<EpicMutationResult>,
  ): Promise<EpicMutationResult> => {
    if (!EPIC_ID_REGEX.test(id)) {
      throw new BacklogError(
        'VALIDATION_ERROR',
        `Invalid epic id "${id}". It must have the format EPIC-<nn> (e.g. EPIC-01).`,
      );
    }
    return withLockedBacklog(lockOwner, async (ctx) => fn(await readEpic(ctx.backlogDir, id), ctx));
  };

  return {
    options,
    cwd,
    env,
    orca,
    actorResolver,
    git,
    now,
    commitFn,
    resolveLocations,
    resolveInitializedDir,
    resolveActorForTickets,
    withLockedBacklog,
    mutateTicket,
    mutateEpic,
  };
}
