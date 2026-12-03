import type { ActorRole, TicketStatus } from './types.ts';

/**
 * Definición declarativa de una transición válida en la máquina de estados (§3 y §4.2).
 */
export interface TransitionSpec {
  readonly from: TicketStatus;
  readonly to: TicketStatus;
  readonly allowedRoles: readonly ActorRole[];
  readonly requiresReason: boolean;
  readonly requiresDepsDone: boolean;
  readonly requiresPr: boolean;
  readonly clearsAssignee: boolean;
  readonly shortcut?: string;
  readonly description: string;
}

/**
 * Tabla declarativa de todas las transiciones válidas del backlog.
 * Cualquier par `(from, to)` fuera de esta tabla está prohibido.
 */
export const STATE_TRANSITIONS: readonly TransitionSpec[] = [
  {
    from: 'propuesta',
    to: 'backlog',
    allowedRoles: ['titular', 'opus'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'approve',
    description: 'Aprobar propuesta y pasarla al backlog',
  },
  {
    from: 'propuesta',
    to: 'descartado',
    allowedRoles: ['titular', 'opus'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'reject',
    description: 'Rechazar propuesta con motivo',
  },
  {
    from: 'backlog',
    to: 'listo',
    allowedRoles: ['titular', 'opus'],
    requiresReason: false,
    requiresDepsDone: true,
    requiresPr: false,
    clearsAssignee: false,
    description: 'Preparar ticket para despacho (requiere dependencias hechas)',
  },
  {
    from: 'listo',
    to: 'backlog',
    allowedRoles: ['titular', 'opus'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    description: 'Devolver ticket al backlog',
  },
  {
    from: 'listo',
    to: 'en-curso',
    allowedRoles: ['titular', 'opus', 'worker'],
    requiresReason: false,
    requiresDepsDone: true,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'start',
    description: 'Iniciar trabajo en el ticket',
  },
  {
    from: 'en-curso',
    to: 'listo',
    allowedRoles: ['titular', 'opus'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: true,
    description: 'Devolver a listo y borrar asignación del worker',
  },
  {
    from: 'en-curso',
    to: 'bloqueado',
    allowedRoles: ['titular', 'opus', 'worker'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'block',
    description: 'Bloquear ticket indicando el motivo',
  },
  {
    from: 'bloqueado',
    to: 'en-curso',
    allowedRoles: ['titular', 'opus', 'worker'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'unblock',
    description: 'Reanudar ticket bloqueado',
  },
  {
    from: 'bloqueado',
    to: 'listo',
    allowedRoles: ['titular', 'opus'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: true,
    description: 'Devolver ticket bloqueado a listo y borrar asignación',
  },
  {
    from: 'en-curso',
    to: 'en-revision',
    allowedRoles: ['titular', 'opus', 'worker'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: true,
    clearsAssignee: false,
    shortcut: 'review',
    description: 'Enviar a revisión con PR abierto',
  },
  {
    from: 'en-revision',
    to: 'en-curso',
    allowedRoles: ['titular', 'opus'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'request-changes',
    description: 'Solicitar cambios en el PR',
  },
  {
    from: 'en-revision',
    to: 'hecho',
    allowedRoles: ['titular', 'sistema'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    description: 'Marcar como hecho tras fusión del PR o cierre manual',
  },
  {
    from: 'en-curso',
    to: 'hecho',
    allowedRoles: ['titular'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    description: 'Cerrar como hecho trabajo del titular sin PR',
  },
  {
    from: 'backlog',
    to: 'descartado',
    allowedRoles: ['titular', 'opus'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket del backlog',
  },
  {
    from: 'listo',
    to: 'descartado',
    allowedRoles: ['titular', 'opus'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket listo',
  },
  {
    from: 'en-curso',
    to: 'descartado',
    allowedRoles: ['titular', 'opus'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket en curso',
  },
  {
    from: 'bloqueado',
    to: 'descartado',
    allowedRoles: ['titular', 'opus'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket bloqueado',
  },
  {
    from: 'en-revision',
    to: 'descartado',
    allowedRoles: ['titular', 'opus'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket en revisión',
  },
  {
    from: 'descartado',
    to: 'backlog',
    allowedRoles: ['titular', 'opus'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    description: 'Reabrir ticket descartado al backlog',
  },
] as const;

const TRANSITION_INDEX = new Map<string, TransitionSpec>(
  STATE_TRANSITIONS.map((spec) => [`${spec.from}->${spec.to}`, spec]),
);

/**
 * Busca la especificación de transición `(from, to)`. Devuelve `undefined` si no existe.
 */
export function findTransitionSpec(
  from: TicketStatus,
  to: TicketStatus,
): TransitionSpec | undefined {
  return TRANSITION_INDEX.get(`${from}->${to}`);
}

/**
 * Lista todas las transiciones definidas que salen del estado `from`.
 */
export function getOutgoingTransitions(from: TicketStatus): readonly TransitionSpec[] {
  return STATE_TRANSITIONS.filter((spec) => spec.from === from);
}
