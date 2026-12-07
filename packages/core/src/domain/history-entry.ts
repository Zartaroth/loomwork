import { HISTORY_ACTIONS, type ActorName, type HistoryAction, type HistoryEntry } from './types.ts';

/**
 * Compatibilidad hacia delante del historial (LW-0030): acciones que esta
 * versión de Loomwork no conoce porque las escribió una versión más nueva.
 */

/**
 * Formato de cualquier acción de historial, conocida o no (§4.2).
 */
export const HISTORY_ACTION_FORMAT_REGEX = /^[a-z][a-z-]*$/;

/**
 * Acción que esta versión de Loomwork no conoce: la escribió una versión más
 * nueva (p. ej. un worker que prueba un comando desde su rama). Es un `string`
 * marcado para que el compilador obligue a distinguirla de las conocidas.
 */
export type ForeignHistoryAction = string & { readonly __foreignHistoryAction: true };

/**
 * Entrada de historial con una acción desconocida. Se conserva tal cual
 * (campos extra y orden de claves incluidos) para no perder nada al reescribir.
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
