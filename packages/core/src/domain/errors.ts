/**
 * Códigos de error estructurados emitidos por el núcleo del backlog.
 */
export type BacklogErrorCode =
  | 'NOT_INITIALIZED'
  | 'MIGRATION_REQUIRED'
  | 'WORKTREE_NOT_FOUND'
  | 'LOCK_TIMEOUT'
  | 'TICKET_NOT_FOUND'
  | 'INVALID_TICKET'
  | 'ID_COLLISION'
  | 'EPIC_NOT_FOUND'
  | 'INVALID_EPIC'
  | 'INVALID_CONFIG'
  | 'INVALID_TRANSITION'
  | 'PERMISSION_DENIED'
  | 'DEPENDENCY_NOT_MET'
  | 'DOR_FAILED'
  | 'WIP_LIMIT'
  | 'VALIDATION_ERROR'
  | 'ACTOR_RESOLUTION_FAILED'
  | 'GIT_ERROR'
  | 'GITHUB_ERROR'
  | 'NOT_IMPLEMENTED';

/**
 * Error de dominio o infraestructura del núcleo `@loomwork/core`.
 * Incluye un código legible por máquina y un mensaje claro en español.
 */
export class BacklogError extends Error {
  readonly code: BacklogErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: BacklogErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'BacklogError';
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
