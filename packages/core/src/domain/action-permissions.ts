import type { ActorRole, HistoryAction } from './types.ts';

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
  | 'test'
  | 'red'
  | 'verify'
  | 'unlock-test'
  | 'epic'
  | 'ticket-epic'
  | 'config-set';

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
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Crear un ticket en estado backlog',
  },
  propose: {
    action: 'propose',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Proponer un ticket nuevo con parent (worker: solo su propio ticket)',
  },
  approve: {
    action: 'approve',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Aprobar una propuesta (proposed → backlog)',
  },
  reject: {
    action: 'reject',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Rechazar una propuesta (proposed → discarded)',
  },
  edit: {
    action: 'edit',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Editar spec, campos, prioridad o dependencias',
  },
  assign: {
    action: 'assign',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Asignar rol/worktree y dispatch de Orca',
  },
  start: {
    action: 'start',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Iniciar un ticket (ready → planning)',
  },
  'plan-submit': {
    action: 'plan-submit',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Enviar plan (planning → plan-review para L/XL o → in-progress para S/M)',
  },
  'plan-approve': {
    action: 'plan-approve',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Aprobar plan (plan-review → in-progress)',
  },
  'plan-reject': {
    action: 'plan-reject',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Rechazar plan con motivo (plan-review → planning)',
  },
  block: {
    action: 'block',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Bloquear un ticket con motivo (in-progress → blocked)',
  },
  unblock: {
    action: 'unblock',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Desbloquear un ticket (blocked → in-progress)',
  },
  review: {
    action: 'review',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Enviar un ticket a revisión con PR (in-progress → in-review)',
  },
  'request-changes': {
    action: 'request-changes',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Solicitar cambios en revisión (in-review → in-progress)',
  },
  complete: {
    action: 'complete',
    allowedRoles: ['owner', 'system'],
    workerRequiresOwnTicket: false,
    description: 'Marcar un ticket como hecho (in-review/in-progress → done)',
  },
  discard: {
    action: 'discard',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Descartar un ticket con motivo (→ discarded)',
  },
  reopen: {
    action: 'reopen',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Reabrir un ticket descartado con motivo (discarded → backlog)',
  },
  unassign: {
    action: 'unassign',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Devolver a ready con motivo y borrar asignación',
  },
  comment: {
    action: 'comment',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Alias de log: añadir una entrada al Log del ticket',
  },
  plan: {
    action: 'plan',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Escribir o sustituir el Plan del ticket',
  },
  task: {
    action: 'task',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Marcar o desmarcar una tarea del Plan',
  },
  log: {
    action: 'log',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Añadir una entrada al Log del ticket',
  },
  report: {
    action: 'report',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Escribir o sustituir la parte libre del Report del ticket',
  },
  test: {
    action: 'test',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Ejecutar los tests afectados del ticket con salida compacta',
  },
  red: {
    action: 'red',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Registrar el commit red y los tests del contrato del ticket',
  },
  verify: {
    action: 'verify',
    allowedRoles: ['owner', 'orchestrator', 'worker'],
    workerRequiresOwnTicket: true,
    description: 'Verificar el bloqueo de los tests del contrato frente al commit red',
  },
  'unlock-test': {
    action: 'unlock-test',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Desbloquear un test del contrato con motivo (solo Orchestrator/Owner)',
  },
  epic: {
    action: 'epic',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Gestionar épicas (create, edit, list, show, close, discard, reopen)',
  },
  'ticket-epic': {
    action: 'ticket-epic',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Asignar o modificar la épica de un ticket (--epic)',
  },
  'config-set': {
    action: 'config-set',
    allowedRoles: ['owner', 'orchestrator'],
    workerRequiresOwnTicket: false,
    description: 'Modificar una clave de configuración en loomwork.yaml',
  },
};

export type NonTransitionHistoryAction =
  'edit' | 'assign' | 'plan' | 'task' | 'log' | 'report' | 'red' | 'verify' | 'unlock-test';

const NON_TRANSITION_ACTIONS: ReadonlySet<string> = new Set<NonTransitionHistoryAction>([
  'edit',
  'assign',
  'plan',
  'task',
  'log',
  'report',
  'red',
  'verify',
  'unlock-test',
]);

export function isNonTransitionHistoryAction(
  action: HistoryAction,
): action is NonTransitionHistoryAction {
  return NON_TRANSITION_ACTIONS.has(action);
}
