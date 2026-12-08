/**
 * Structured error codes emitted by the backlog core.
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
 * Domain or infrastructure error of the `@loomwork/core` core.
 * Includes a machine-readable code and a clear message in English.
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
