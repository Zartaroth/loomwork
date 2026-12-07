import {
  BacklogService,
  type ActorContext,
  type BacklogServiceOptions,
} from '../../vendor/backlog-core.mjs';

/**
 * Identidad explícita del owner para cualquier operación iniciada desde el panel de Orca (§2.3).
 * Evita que el núcleo deduzca el rol como `worker` u `orchestrator` si el proceso del plugin hereda
 * variables de sesión, terminal o rol del entorno desde el que se lanzó Orca.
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
  reason: 'Acción del owner desde el panel Kanban de Orca (identidad explícita).',
};

/**
 * Devuelve una copia del entorno sin variables de sesión, terminal o rol de agente.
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
 * Instancia `BacklogService` fijando explícitamente el actor `owner`.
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
