import {
  findTransitionSpec,
  getOutgoingTransitions,
  type TransitionSpec,
} from './state-machine.ts';
import type {
  ActorContext,
  ActorName,
  ActorRole,
  TicketFrontmatter,
  TicketId,
  TicketStatus,
} from './types.ts';

/**
 * Acciones de la matriz declarativa de roles (§4.4).
 */
export type BacklogAction =
  | 'create'
  | 'propose'
  | 'approve'
  | 'reject'
  | 'edit'
  | 'assign'
  | 'start'
  | 'plan-submit'
  | 'plan-approve'
  | 'plan-reject'
  | 'block'
  | 'unblock'
  | 'review'
  | 'request-changes'
  | 'complete'
  | 'discard'
  | 'reopen'
  | 'unassign'
  | 'comment'
  | 'plan'
  | 'task'
  | 'log'
  | 'report'
  | 'epic'
  | 'ticket-epic';

/**
 * Regla declarativa de permiso para una acción.
 */
export interface ActionPermissionSpec {
  readonly action: BacklogAction;
  readonly allowedRoles: readonly ActorRole[];
  readonly workerRequiresOwnTicket: boolean;
  readonly description: string;
}

/**
 * Matriz declarativa de permisos por acción (§4.4).
 */
export const ACTION_PERMISSIONS: Readonly<Record<BacklogAction, ActionPermissionSpec>> = {
  create: {
    action: 'create',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Crear un ticket en estado backlog',
  },
  propose: {
    action: 'propose',
    allowedRoles: ['titular', 'opus', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Proponer un ticket nuevo con parent (worker: solo su propio ticket)',
  },
  approve: {
    action: 'approve',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Aprobar una propuesta (proposed → backlog)',
  },
  reject: {
    action: 'reject',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Rechazar una propuesta (proposed → discarded)',
  },
  edit: {
    action: 'edit',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Editar spec, campos, prioridad o dependencias',
  },
  assign: {
    action: 'assign',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Asignar agente y dispatch de Orca',
  },
  start: {
    action: 'start',
    allowedRoles: ['titular', 'opus', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Iniciar un ticket (ready → planning)',
  },
  'plan-submit': {
    action: 'plan-submit',
    allowedRoles: ['titular', 'opus', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Enviar plan (planning → plan-review para L/XL o → in-progress para S/M)',
  },
  'plan-approve': {
    action: 'plan-approve',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Aprobar plan (plan-review → in-progress)',
  },
  'plan-reject': {
    action: 'plan-reject',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Rechazar plan con motivo (plan-review → planning)',
  },
  block: {
    action: 'block',
    allowedRoles: ['titular', 'opus', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Bloquear un ticket con motivo (in-progress → blocked)',
  },
  unblock: {
    action: 'unblock',
    allowedRoles: ['titular', 'opus', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Desbloquear un ticket (blocked → in-progress)',
  },
  review: {
    action: 'review',
    allowedRoles: ['titular', 'opus', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Enviar un ticket a revisión con PR (in-progress → in-review)',
  },
  'request-changes': {
    action: 'request-changes',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Solicitar cambios en revisión (in-review → in-progress)',
  },
  complete: {
    action: 'complete',
    allowedRoles: ['titular', 'sistema'],
    workerRequiresOwnTicket: false,
    description: 'Marcar un ticket como hecho (in-review/in-progress → done)',
  },
  discard: {
    action: 'discard',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Descartar un ticket con motivo (→ discarded)',
  },
  reopen: {
    action: 'reopen',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Reabrir un ticket descartado con motivo (discarded → backlog)',
  },
  unassign: {
    action: 'unassign',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Devolver a ready con motivo y borrar asignación',
  },
  comment: {
    action: 'comment',
    allowedRoles: ['titular', 'opus', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Alias de log: añadir una entrada al Log del ticket',
  },
  plan: {
    action: 'plan',
    allowedRoles: ['titular', 'opus', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Escribir o sustituir el Plan del ticket',
  },
  task: {
    action: 'task',
    allowedRoles: ['titular', 'opus', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Marcar o desmarcar una tarea del Plan',
  },
  log: {
    action: 'log',
    allowedRoles: ['titular', 'opus', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Añadir una entrada al Log del ticket',
  },
  report: {
    action: 'report',
    allowedRoles: ['titular', 'opus', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Escribir o sustituir el Report del ticket',
  },
  epic: {
    action: 'epic',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Gestionar épicas (create, edit, list, show, close, discard, reopen)',
  },
  'ticket-epic': {
    action: 'ticket-epic',
    allowedRoles: ['titular', 'opus'],
    workerRequiresOwnTicket: false,
    description: 'Asignar o modificar la épica de un ticket (--epic)',
  },
};

/**
 * Mapea el nombre de actor almacenado en YAML (`history[].by`) al rol de autorización.
 */
export function actorNameToRole(actor: ActorName): ActorRole {
  if (actor === 'titular') {
    return 'titular';
  }
  if (actor === 'opus') {
    return 'opus';
  }
  if (actor === 'sistema') {
    return 'sistema';
  }
  return 'worker';
}

/**
 * Comprueba si un worker es el propietario asignado de un ticket.
 */
export function isTicketOwnedByActor(ticket: TicketFrontmatter, actor: ActorContext): boolean {
  if (actor.role !== 'worker') {
    return true;
  }
  if (!ticket.assignee) {
    return false;
  }
  if (actor.sessionId && ticket.assignee.session === actor.sessionId) {
    return true;
  }
  if (actor.dispatchId && ticket.assignee.dispatch === actor.dispatchId) {
    return true;
  }
  return false;
}

export type PermissionCheckResult = { allowed: true } | { allowed: false; reason: string };

/**
 * Evalúa si `actor` puede ejecutar `action` sobre `ticket` (cuando la acción aplica a un ticket).
 */
export function canActorPerformAction(
  action: BacklogAction,
  actor: ActorContext,
  ticket?: TicketFrontmatter,
): PermissionCheckResult {
  const spec = ACTION_PERMISSIONS[action];
  if (!spec.allowedRoles.includes(actor.role)) {
    return {
      allowed: false,
      reason: `El rol "${actor.role}" (${actor.actor}) no tiene permiso para "${action}" (${spec.description}). Roles permitidos: ${spec.allowedRoles.join(', ')}.`,
    };
  }
  if (actor.role === 'worker' && spec.workerRequiresOwnTicket) {
    if (!ticket) {
      return {
        allowed: false,
        reason: `Un worker necesita un ticket asignado para ejecutar "${action}".`,
      };
    }
    if (!isTicketOwnedByActor(ticket, actor)) {
      return {
        allowed: false,
        reason: `El worker "${actor.actor}" solo puede ejecutar "${action}" sobre su propio ticket asignado (${ticket.id} no coincide con su sesión/dispatch).`,
      };
    }
    if (
      (action === 'plan' || action === 'task') &&
      ticket.status !== 'planning' &&
      ticket.status !== 'in-progress'
    ) {
      return {
        allowed: false,
        reason: `Un worker solo puede modificar el Plan de ${ticket.id} en estado "planning" o "in-progress" (estado actual: "${ticket.status}").`,
      };
    }
    if (action === 'report' && ticket.status !== 'in-progress') {
      return {
        allowed: false,
        reason: `Un worker solo puede escribir el Report de ${ticket.id} en estado "in-progress" (estado actual: "${ticket.status}").`,
      };
    }
  }
  return { allowed: true };
}

export type TransitionEvaluation =
  | { allowed: true; spec: TransitionSpec }
  | { allowed: false; reason: string; spec?: TransitionSpec };

export interface TransitionEvaluationOptions {
  /** Mapa de tickets del backlog para verificar dependencias en `ready`/`planning`. */
  ticketsById?: ReadonlyMap<TicketId, TicketFrontmatter>;
  /** Motivo proporcionado para la transición (si se evalúa antes de ejecutar). */
  reason?: string;
  /** Número de PR proporcionado o ya presente en el ticket. */
  pr?: number | null;
  /** Si se deben ignorar comprobaciones de parámetros aún no introducidos (p. ej. modal en plugin). */
  ignoreInputRequirements?: boolean;
}

/**
 * Evalúa si `actor` puede mover `ticket` al estado `to`, devolviendo el motivo exacto si se rechaza.
 */
export function evaluateTransition(
  ticket: TicketFrontmatter,
  to: TicketStatus,
  actor: ActorContext,
  options: TransitionEvaluationOptions = {},
): TransitionEvaluation {
  if (ticket.status === to) {
    return {
      allowed: false,
      reason: `El ticket ${ticket.id} ya se encuentra en estado "${to}".`,
    };
  }

  const spec = findTransitionSpec(ticket.status, to);
  if (!spec) {
    return {
      allowed: false,
      reason: `Transición no permitida por la máquina de estados: "${ticket.status}" → "${to}".`,
    };
  }

  if (!spec.allowedRoles.includes(actor.role)) {
    return {
      allowed: false,
      spec,
      reason: `El rol "${actor.role}" (${actor.actor}) no puede mover un ticket de "${ticket.status}" a "${to}". Roles permitidos: ${spec.allowedRoles.join(', ')}.`,
    };
  }

  if (actor.role === 'worker' && !isTicketOwnedByActor(ticket, actor)) {
    return {
      allowed: false,
      spec,
      reason: `El worker "${actor.actor}" solo puede mover su propio ticket asignado (${ticket.id} no está asignado a su sesión ni dispatch).`,
    };
  }

  if (spec.allowedSizes && !spec.allowedSizes.includes(ticket.size)) {
    return {
      allowed: false,
      spec,
      reason: `Los tickets de tamaño "${ticket.size}" no pueden pasar de "${ticket.status}" a "${to}" (tamaños permitidos: ${spec.allowedSizes.join(', ')}).`,
    };
  }

  if (spec.requiresDepsDone && options.ticketsById) {
    const pendingDeps: string[] = [];
    for (const depId of ticket.deps) {
      const dep = options.ticketsById.get(depId);
      if (!dep) {
        pendingDeps.push(`${depId} (no existe)`);
      } else if (dep.status !== 'done') {
        pendingDeps.push(`${depId} (${dep.status})`);
      }
    }
    if (pendingDeps.length > 0) {
      return {
        allowed: false,
        spec,
        reason: `No se puede pasar ${ticket.id} a "${to}" porque tiene dependencias sin terminar: ${pendingDeps.join(', ')}.`,
      };
    }
  }

  if (!options.ignoreInputRequirements) {
    if (spec.requiresReason && (!options.reason || options.reason.trim().length === 0)) {
      return {
        allowed: false,
        spec,
        reason: `La transición "${ticket.status}" → "${to}" requiere indicar un motivo (--reason).`,
      };
    }
    const effectivePr = options.pr ?? ticket.pr;
    if (spec.requiresPr && (!effectivePr || effectivePr <= 0)) {
      return {
        allowed: false,
        spec,
        reason: `La transición "${ticket.status}" → "${to}" requiere indicar un número de PR válido (--pr).`,
      };
    }
  }

  return { allowed: true, spec };
}

export interface AllowedTransitionOption {
  readonly to: TicketStatus;
  readonly allowed: boolean;
  readonly reason?: string;
  readonly spec: TransitionSpec;
}

/**
 * Consulta pensada para el panel Kanban: devuelve todas las transiciones posibles
 * desde el estado actual del ticket indicando cuáles puede hacer este actor y por qué motivo
 * están desactivadas las demás.
 */
export function getAllowedTransitions(
  ticket: TicketFrontmatter,
  actor: ActorContext,
  ticketsById?: ReadonlyMap<TicketId, TicketFrontmatter>,
): readonly AllowedTransitionOption[] {
  return getOutgoingTransitions(ticket.status).map((spec) => {
    const result = evaluateTransition(ticket, spec.to, actor, {
      ticketsById,
      ignoreInputRequirements: true,
    });
    if (result.allowed) {
      return { to: spec.to, allowed: true, spec };
    }
    return { to: spec.to, allowed: false, reason: result.reason, spec };
  });
}
