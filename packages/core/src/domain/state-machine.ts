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
    description: 'Start planning the ticket',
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
    description: 'Send plan to review (size L/XL)',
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
    description: 'Send plan and start execution (size S/M)',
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
    description: 'Approve plan and move to execution',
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
    description: 'Reject plan with a reason and return to planning',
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
    description: 'Return to ready from planning and clear the assignment',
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
    description: 'Return to ready from plan-review and clear the assignment',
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
    description: 'Return to ready and clear the worker assignment',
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
    description: 'Return blocked ticket to ready and clear the assignment',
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
    description: 'Block ticket with a reason',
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
    description: 'Send to review with an open PR',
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
    description: 'Request changes on the PR',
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
    description: 'Mark as done after the PR is merged or closed manually',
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
    description: 'Close owner work as done without a PR',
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
    description: 'Discard ticket from the backlog',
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
    description: 'Reopen discarded ticket to the backlog',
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
