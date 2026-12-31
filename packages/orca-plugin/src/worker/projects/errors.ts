/** The key a request carries is missing, unknown or belongs to a project that is not open. */
export class ProjectMismatchError extends Error {
  readonly code = 'PROJECT_MISMATCH';

  constructor(message?: string) {
    super(
      `PROJECT_MISMATCH: ${message ?? 'This board belongs to a project that is not open, or the request names no known project. Nothing was written.'}`,
    );
    this.name = 'ProjectMismatchError';
  }
}
