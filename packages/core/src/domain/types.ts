/**
 * Tipos permitidos para un ticket en el frontmatter YAML (§2.2).
 */
export const TICKET_TYPES = ['feature', 'bug', 'fix', 'chore', 'docs', 'spike'] as const;
export type TicketType = (typeof TICKET_TYPES)[number];

/**
 * Tipos permitidos al proponer un ticket desde `propose` (§5, sin `spike`).
 */
export const PROPOSE_TYPES = ['feature', 'bug', 'fix', 'chore', 'docs'] as const;
export type ProposeType = (typeof PROPOSE_TYPES)[number];

/**
 * Áreas válidas del monorepo.
 */
export const TICKET_AREAS = ['api', 'panel', 'portal', 'packages', 'e2e', 'docs', 'tools'] as const;
export type TicketArea = (typeof TICKET_AREAS)[number];

/**
 * Agentes asignables a un ticket.
 */
export const AGENT_NAMES = ['agy', 'sonnet', 'haiku', 'opus', 'titular'] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

/**
 * Actores que pueden quedar registrados en `created.by`, `history[].by` y `comments[].by`.
 */
export const ACTOR_NAMES = ['agy', 'sonnet', 'haiku', 'opus', 'titular', 'sistema'] as const;
export type ActorName = (typeof ACTOR_NAMES)[number];

/**
 * Roles de autorización reconocidos por la matriz de permisos (§4).
 */
export const ACTOR_ROLES = ['titular', 'opus', 'worker', 'sistema'] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];

/**
 * Tamaños estimados de un ticket.
 */
export const TICKET_SIZES = ['S', 'M', 'L', 'XL'] as const;
export type TicketSize = (typeof TICKET_SIZES)[number];

/**
 * Niveles de prioridad.
 */
export const TICKET_PRIORITIES = ['alta', 'media', 'baja'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

/**
 * Los 8 estados del flujo del backlog (§3).
 */
export const TICKET_STATUSES = [
  'propuesta',
  'backlog',
  'listo',
  'en-curso',
  'bloqueado',
  'en-revision',
  'hecho',
  'descartado',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/**
 * Acciones registradas en el historial de un ticket.
 */
export const HISTORY_ACTIONS = [
  'create',
  'propose',
  'move',
  'approve',
  'reject',
  'edit',
  'assign',
] as const;
export type HistoryAction = (typeof HISTORY_ACTIONS)[number];

/**
 * Identificador de ticket con formato `FIV-NNNN`.
 */
export type TicketId = `FIV-${string}`;

/**
 * Fase del plan de entrega (0–5) o `null` si no pertenece a ninguna fase.
 */
export type TicketPhase = 0 | 1 | 2 | 3 | 4 | 5 | null;

/**
 * Asignación actual de un ticket a un worker de Orca.
 */
export interface TicketAssignee {
  dispatch: string | null;
  session: string | null;
}

/**
 * Metadatos de sincronización con GitHub Projects (BK-2).
 */
export interface TicketGithubRef {
  issue: number;
  item: string | null;
}

/**
 * Registro de creación de un ticket.
 */
export interface TicketCreated {
  at: string;
  by: ActorName;
}

/**
 * Entrada individual del historial inmutable de un ticket.
 */
export interface HistoryEntry {
  at: string;
  by: ActorName;
  action: HistoryAction;
  from?: TicketStatus;
  to?: TicketStatus;
  reason?: string;
  pr?: number;
}

/**
 * Comentario en un ticket.
 */
export interface TicketComment {
  at: string;
  by: ActorName;
  text: string;
}

/**
 * Frontmatter completo de un fichero `tickets/FIV-NNNN.md`.
 */
export interface TicketFrontmatter {
  id: TicketId;
  title: string;
  type: TicketType;
  phase: TicketPhase;
  area: TicketArea[];
  agent: AgentName;
  size: TicketSize;
  priority: TicketPriority;
  status: TicketStatus;
  deps: TicketId[];
  parent: TicketId | null;
  assignee: TicketAssignee | null;
  branch: string | null;
  pr: number | null;
  github: TicketGithubRef | null;
  created: TicketCreated;
  history: HistoryEntry[];
  comments: TicketComment[];
}

/**
 * Ticket completo: frontmatter validado más cuerpo Markdown (la spec).
 */
export interface Ticket {
  frontmatter: TicketFrontmatter;
  body: string;
}

/**
 * Identidad resuelta del actor que invoca una operación.
 */
export interface ActorContext {
  role: ActorRole;
  actor: ActorName;
  sessionId: string | null;
  dispatchId: string | null;
  terminalHandle: string | null;
  orcaAgent: string | null;
  reason: string;
}

/**
 * Definición de fase en `backlog.yaml`.
 */
export interface PhaseConfig {
  id: 0 | 1 | 2 | 3 | 4 | 5;
  name: string;
  description: string;
}

/**
 * Definición de estado en `backlog.yaml`.
 */
export interface StatusConfig {
  id: TicketStatus;
  column: string;
  description: string;
}

/**
 * Configuración global en `.backlog/backlog.yaml`.
 */
export interface BacklogConfig {
  version: number;
  project: {
    name: string;
    ticketPrefix: string;
  };
  phases: PhaseConfig[];
  statuses: StatusConfig[];
  fields: {
    types: TicketType[];
    areas: TicketArea[];
    agents: AgentName[];
    sizes: TicketSize[];
    priorities: TicketPriority[];
  };
  roles: Record<ActorRole, string>;
  github: {
    owner: string | null;
    repo: string | null;
    projectNumber: number | null;
    projectId: string | null;
    fieldIds: Record<string, string>;
  };
}
