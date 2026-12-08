import { HISTORY_ACTIONS, type ActorName, type HistoryAction } from '../shared/index.ts';
import type { HistoryEntry } from './types.ts';

/**
 * Forward compatibility of the history (LW-0030): actions that this
 * Loomwork version does not know because a newer version wrote them.
 */

/**
 * Format of any history action, known or not (§4.2).
 */
export const HISTORY_ACTION_FORMAT_REGEX = /^[a-z][a-z-]*$/;

/**
 * Action this Loomwork version does not know: written by a newer
 * version (e.g. a worker that tries a command from its branch). It is a `string`
 * branded so the compiler forces it to be told apart from the known ones.
 */
export type ForeignHistoryAction = string & { readonly __foreignHistoryAction: true };

/**
 * History entry with an unknown action. It is kept as is
 * (extra fields and key order included) so nothing is lost when rewriting.
 */
export interface ForeignHistoryEntry {
  at: string;
  by: ActorName;
  action: ForeignHistoryAction;
  readonly [field: string]: unknown;
}

export function isKnownHistoryAction(action: string): action is HistoryAction {
  return (HISTORY_ACTIONS as readonly string[]).includes(action);
}

export function isForeignHistoryEntry(entry: HistoryEntry): entry is ForeignHistoryEntry {
  return !isKnownHistoryAction(entry.action);
}
