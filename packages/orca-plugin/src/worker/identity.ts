import {
  BacklogService,
  type ActorContext,
  type BacklogServiceOptions,
} from '../../vendor/backlog-core.mjs';

/**
 * Identidad explícita del titular para cualquier operación iniciada desde el panel de Orca (§4.1 y §7.2).
 * Evita que el núcleo deduzca el rol como `worker` u `opus` si el proceso del plugin hereda
 * `ORCA_AGENT_SESSION_ID` o `ORCA_TERMINAL_HANDLE` del entorno desde el que se lanzó Orca.
 */
export const TITULAR_ACTOR: ActorContext = {
  role: 'titular',
  actor: 'titular',
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'Acción del titular desde el panel Kanban de Orca (identidad explícita).',
};

/**
 * Devuelve una copia del entorno sin variables de sesión o terminal de agente de Orca.
 */
export function buildSanitizedPluginEnv(
  sourceEnv: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const sanitized: NodeJS.ProcessEnv = { ...sourceEnv };
  delete sanitized.ORCA_AGENT_SESSION_ID;
  delete sanitized.ORCA_TERMINAL_HANDLE;
  return sanitized;
}

/**
 * Instancia `BacklogService` fijando explícitamente el actor `titular`.
 */
export function createTitularBacklogService(
  options: Omit<BacklogServiceOptions, 'actorOverride'> = {},
): BacklogService {
  return new BacklogService({
    ...options,
    env: buildSanitizedPluginEnv(options.env ?? process.env),
    actorOverride: TITULAR_ACTOR,
  });
}
