import {
  BacklogService,
  type ActorContext,
  type BacklogServiceOptions,
} from '../../vendor/backlog-core.mjs';

/**
 * Explicit owner identity for any operation started from the Orca panel (§2.3).
 * Prevents the core from inferring the role as `worker` or `orchestrator` when the plugin process inherits
 * session, terminal or role variables from the environment Orca was launched from.
 */
export const OWNER_ACTOR: ActorContext = {
  role: 'owner',
  tier: null,
  actor: 'owner',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'Owner action from the Orca Kanban panel (explicit identity).',
};

/**
 * Returns a copy of the environment without session, terminal or agent role variables.
 */
export function buildSanitizedPluginEnv(
  sourceEnv: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const sanitized: NodeJS.ProcessEnv = { ...sourceEnv };
  delete sanitized.ORCA_AGENT_SESSION_ID;
  delete sanitized.ORCA_TERMINAL_HANDLE;
  delete sanitized.LOOMWORK_ROLE;
  delete sanitized.LOOMWORK_TIER;
  return sanitized;
}

/**
 * Creates a `BacklogService` explicitly fixing the actor `owner`.
 */
export function createOwnerBacklogService(
  options: Omit<BacklogServiceOptions, 'actorOverride'> = {},
): BacklogService {
  return new BacklogService({
    ...options,
    env: buildSanitizedPluginEnv(options.env ?? process.env),
    actorOverride: OWNER_ACTOR,
  });
}
