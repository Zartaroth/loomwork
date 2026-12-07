import type { ActorRole, TicketSize, TicketStatus } from './types.ts';

/**
 * Definición declarativa de una transición válida en la máquina de estados (§4.3 y §4.4).
 */
export interface TransitionSpec {
  readonly from: TicketStatus;
  readonly to: TicketStatus;
  readonly allowedRoles: readonly ActorRole[];
  readonly allowedSizes?: readonly TicketSize[];
  readonly requiresReason: boolean;
  readonly requiresDepsDone: boolean;
  readonly requiresPr: boolean;
  readonly clearsAssignee: boolean;
  readonly shortcut?: string;
  readonly description: string;
}

/**
 * Tabla declarativa de todas las transiciones válidas del backlog (esquema v2).
 * Cualquier par `(from, to)` fuera de esta tabla está prohibido.
 */
export const STATE_TRANSITIONS: readonly TransitionSpec[] = [
  {
    from: 'proposed',
    to: 'backlog',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'approve',
    description: 'Aprobar propuesta y pasarla al backlog',
  },
  {
    from: 'proposed',
    to: 'discarded',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'reject',
    description: 'Rechazar propuesta con motivo',
  },
  {
    from: 'backlog',
    to: 'ready',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: false,
    requiresDepsDone: true,
    requiresPr: false,
    clearsAssignee: false,
    description: 'Preparar ticket para despacho (requiere dependencias hechas)',
  },
  {
    from: 'ready',
    to: 'backlog',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    description: 'Devolver ticket al backlog',
  },
  {
    from: 'ready',
    to: 'planning',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    requiresReason: false,
    requiresDepsDone: true,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'start',
    description: 'Iniciar planificación del ticket',
  },
  {
    from: 'planning',
    to: 'plan-review',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    allowedSizes: ['L', 'XL'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'plan-submit',
    description: 'Enviar plan a revisión (tamaño L/XL)',
  },
  {
    from: 'planning',
    to: 'in-progress',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    allowedSizes: ['S', 'M'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'plan-submit',
    description: 'Enviar plan y comenzar ejecución (tamaño S/M)',
  },
  {
    from: 'plan-review',
    to: 'in-progress',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'plan-approve',
    description: 'Aprobar plan y pasar a ejecución',
  },
  {
    from: 'plan-review',
    to: 'planning',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'plan-reject',
    description: 'Rechazar plan con motivo y devolver a planificación',
  },
  {
    from: 'planning',
    to: 'ready',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: true,
    shortcut: 'unassign',
    description: 'Devolver a ready desde planning y borrar asignación',
  },
  {
    from: 'plan-review',
    to: 'ready',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: true,
    shortcut: 'unassign',
    description: 'Devolver a ready desde plan-review y borrar asignación',
  },
  {
    from: 'in-progress',
    to: 'ready',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: true,
    shortcut: 'unassign',
    description: 'Devolver a ready y borrar asignación del worker',
  },
  {
    from: 'blocked',
    to: 'ready',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: true,
    shortcut: 'unassign',
    description: 'Devolver ticket bloqueado a ready y borrar asignación',
  },
  {
    from: 'in-progress',
    to: 'blocked',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'block',
    description: 'Bloquear ticket indicando el motivo',
  },
  {
    from: 'blocked',
    to: 'in-progress',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'unblock',
    description: 'Reanudar ticket bloqueado',
  },
  {
    from: 'in-progress',
    to: 'in-review',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: true,
    clearsAssignee: false,
    shortcut: 'review',
    description: 'Enviar a revisión con PR abierto',
  },
  {
    from: 'in-review',
    to: 'in-progress',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'request-changes',
    description: 'Solicitar cambios en el PR',
  },
  {
    from: 'in-review',
    to: 'done',
    allowedRoles: ['owner', 'system'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'complete',
    description: 'Marcar como done tras fusión del PR o cierre manual',
  },
  {
    from: 'in-progress',
    to: 'done',
    allowedRoles: ['owner'],
    requiresReason: false,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'complete',
    description: 'Cerrar como done trabajo del owner sin PR',
  },
  {
    from: 'backlog',
    to: 'discarded',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket del backlog',
  },
  {
    from: 'ready',
    to: 'discarded',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket en ready',
  },
  {
    from: 'planning',
    to: 'discarded',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket en planning',
  },
  {
    from: 'plan-review',
    to: 'discarded',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket en plan-review',
  },
  {
    from: 'in-progress',
    to: 'discarded',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket in-progress',
  },
  {
    from: 'blocked',
    to: 'discarded',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket bloqueado',
  },
  {
    from: 'in-review',
    to: 'discarded',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'discard',
    description: 'Descartar ticket in-review',
  },
  {
    from: 'discarded',
    to: 'backlog',
    allowedRoles: ['owner', 'orchestrator'],
    requiresReason: true,
    requiresDepsDone: false,
    requiresPr: false,
    clearsAssignee: false,
    shortcut: 'reopen',
    description: 'Reabrir ticket descartado al backlog',
  },
] as const;

const TRANSITION_INDEX = new Map<string, TransitionSpec>(
  STATE_TRANSITIONS.map((spec) => [`${spec.from}->${spec.to}`, spec]),
);

/**
 * Busca la especificación de transición `(from, to)` vigente (v2). Devuelve `undefined` si no existe.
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
