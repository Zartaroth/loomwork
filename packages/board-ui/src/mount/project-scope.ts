import type { BacklogSnapshot } from '../protocol/index.ts';
import { DEFAULT_FILTERS } from '../domain/index.ts';
import type { PanelAppState } from '../state/index.ts';

/** Requests that never carry a project: they act on a host object, not on a backlog. */
const UNSCOPED_METHODS = new Set([
  'backlog.panelAck',
  'backlog.openWorktree',
  'backlog.focusWorkerChat',
  'backlog.openBoard',
  'backlog.setLoomworkPath',
]);

/**
 * The identity of the project a snapshot is about: its key, or the folder of a project without a
 * board. Two snapshots with the same identity are the same project.
 */
export function projectIdentity(snapshot: BacklogSnapshot | null): string | null {
  if (!snapshot) {
    return null;
  }
  if (snapshot.projectKey) {
    return snapshot.projectKey;
  }
  return snapshot.project?.path ? `none:${snapshot.project.path}` : null;
}

/**
 * Adds the project the surface shows to a request, so the worker never uses "the last one". A
 * surface with no project sends none and the host refuses a write.
 */
export function scopePayload(method: string, payload: unknown, key: string | null): unknown {
  if (!method.startsWith('backlog.') || UNSCOPED_METHODS.has(method)) {
    return payload;
  }
  const base =
    payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};
  return key === null ? base : { ...base, projectKey: key };
}

/** Whether an event or reply that names a project belongs to the project of the surface. */
export function isOwnProject(eventKey: string | null | undefined, ownKey: string | null): boolean {
  return eventKey === undefined || eventKey === ownKey;
}

/**
 * A surface moved to another project: a drag, a modal, a draft, the selection and the filters of
 * the previous project must never carry over.
 */
export function resetStateForProject(state: PanelAppState): void {
  state.modal = { kind: 'none' };
  state.rejectedDrag = null;
  state.errorBanner = null;
  state.draggingTicketId = null;
  state.dragOverColumn = null;
  state.selectedTicketId = null;
  state.focusedTicketId = null;
  state.proposalsOpen = false;
  state.editorFallbackDrawerOpen = false;
  state.compactFiltersOpen = false;
  state.filters = { ...DEFAULT_FILTERS };
  state.collapsedListGroups = {};
  state.kanbanColumnsExpanded = {};
  state.discardedExpanded = false;
}
