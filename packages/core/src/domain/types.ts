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
 * Área de un ticket: kebab-case en minúsculas, declarada en `fields.areas` de `loomwork.yaml`.
 */
export type TicketArea = string;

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
 * Los 10 estados del flujo del backlog (§4.3).
 */
export const TICKET_STATUSES = [
  'proposed',
  'backlog',
  'ready',
  'planning',
  'plan-review',
  'in-progress',
  'blocked',
  'in-review',
  'done',
  'discarded',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/**
 * Estados heredados en español (esquema v1 y `.backlog/backlog.yaml`).
 */
export const LEGACY_SPANISH_STATUSES = [
  'propuesta',
  'backlog',
  'listo',
  'en-curso',
  'bloqueado',
  'en-revision',
  'hecho',
  'descartado',
] as const;
export type LegacySpanishStatus = (typeof LEGACY_SPANISH_STATUSES)[number];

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
  'plan',
  'task',
  'log',
  'report',
] as const;
export type HistoryAction = (typeof HISTORY_ACTIONS)[number];

/**
 * Nombres canónicos de las cuatro secciones del cuerpo de un ticket.
 */
export const TICKET_SECTION_NAMES = ['spec', 'plan', 'log', 'report'] as const;
export type TicketSectionName = (typeof TICKET_SECTION_NAMES)[number];

/**
 * Contenido estructurado de las cuatro secciones de un ticket.
 */
export interface TicketSections {
  spec: string;
  plan: string;
  log: string;
  report: string;
}

/**
 * Tarea individual dentro de la sección `## Plan`.
 */
export interface PlanTask {
  id: string;
  number: number;
  done: boolean;
  text: string;
}

/**
 * Entrada individual dentro de la sección `## Log`.
 */
export interface LogEntry {
  at: string;
  by: ActorName;
  text: string;
}

/**
 * Versión de reglas con la que se registró una entrada heredada del historial.
 */
export type HistoryRuleVersion = 'v1';

/**
 * Identificador de ticket con formato `<PREFIJO>-NNNN`; el prefijo es `project.ticketPrefix`.
 */
export type TicketId = `${string}-${string}`;

/**
 * Estados posibles de una épica.
 */
export const EPIC_STATUSES = ['open', 'closed', 'discarded'] as const;
export type EpicStatus = (typeof EPIC_STATUSES)[number];

/**
 * Identificador de épica con formato `EPIC-<nn>` (2 dígitos mínimo, creciendo si hace falta).
 */
export type EpicId = `EPIC-${string}`;

/**
 * Acciones registradas en el historial de una épica.
 */
export const EPIC_HISTORY_ACTIONS = ['create', 'edit', 'close', 'discard', 'reopen'] as const;
export type EpicHistoryAction = (typeof EPIC_HISTORY_ACTIONS)[number];

/**
 * Entrada individual del historial de una épica.
 */
export interface EpicHistoryEntry {
  at: string;
  by: ActorName;
  action: EpicHistoryAction;
  from?: EpicStatus;
  to?: EpicStatus;
  reason?: string;
}

/**
 * Frontmatter completo de un fichero `epics/EPIC-<nn>.md`.
 */
export interface EpicFrontmatter {
  id: EpicId;
  title: string;
  phase?: number | null;
  sdd?: string | null;
  status: EpicStatus;
  created: TicketCreated;
  history: EpicHistoryEntry[];
}

/**
 * Épica completa: frontmatter validado y cuerpo Markdown libre (objetivo y alcance).
 */
export interface Epic {
  frontmatter: EpicFrontmatter;
  body: string;
}

/**
 * Id de fase (entero no negativo declarado en `phases` de `loomwork.yaml`) o `null`.
 */
export type TicketPhase = number | null;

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
  rules?: HistoryRuleVersion;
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
 * Frontmatter completo de un fichero `tickets/<PREFIJO>-NNNN.md` (esquema v3).
 */
export interface TicketFrontmatter {
  id: TicketId;
  epic?: EpicId;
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
}

/**
 * Frontmatter de ticket en esquema v1/v2 (incluye `comments` heredados).
 */
export interface TicketFrontmatterV2 extends TicketFrontmatter {
  comments: TicketComment[];
}

/**
 * Ticket completo: frontmatter validado, cuerpo Markdown canónico y sus cuatro secciones.
 */
export interface Ticket {
  frontmatter: TicketFrontmatter;
  body: string;
  sections: TicketSections;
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
 * Definición de fase en `loomwork.yaml`.
 */
export interface PhaseConfig {
  id: number;
  name: string;
  description: string;
}

/**
 * Definición de estado en `loomwork.yaml`.
 */
export interface StatusConfig {
  id: TicketStatus;
  column: string;
  description: string;
}

/**
 * Definición de estado en `loomwork.yaml` v1 / `backlog.yaml`.
 */
export interface LegacyStatusConfig {
  id: LegacySpanishStatus;
  column: string;
  description: string;
}

/**
 * Roles del roster en `loomwork.yaml`.
 */
export const ROSTER_ROLES = ['orchestrator', 'builder', 'solver', 'runner'] as const;
export type RosterRole = (typeof ROSTER_ROLES)[number];

/**
 * Entrada individual del roster en `loomwork.yaml`.
 */
export interface RosterEntry {
  tool: string;
  model?: string;
  effort?: string;
}

/**
 * Asignación de herramienta y modelo para cada rol del flujo.
 */
export type RosterConfig = Record<RosterRole, RosterEntry>;

/**
 * Configuración global en `.loomwork/loomwork.yaml` (esquema v3).
 */
export interface BacklogConfig {
  schemaVersion: 3;
  project: {
    name: string;
    ticketPrefix: string;
    language: string;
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
  roster: RosterConfig;
  github: {
    owner: string | null;
    repo: string | null;
    projectNumber: number | null;
    projectId: string | null;
    projectTitle?: string;
    fieldIds: Record<string, string>;
  };
  orca: Record<string, unknown>;
  wip?: Record<string, unknown>;
  dor?: Record<string, unknown>;
  tdd?: Record<string, unknown>;
}

export type LoomworkConfig = BacklogConfig;

/**
 * Configuración en `.loomwork/loomwork.yaml` (esquema v2, previo a secciones de ticket).
 */
export interface BacklogConfigV2 extends Omit<BacklogConfig, 'schemaVersion'> {
  schemaVersion: 2;
}

/**
 * Configuración en `.loomwork/loomwork.yaml` (esquema v1, previo a estados en inglés).
 */
export interface BacklogConfigV1 extends Omit<BacklogConfig, 'schemaVersion' | 'statuses'> {
  schemaVersion: 1;
  statuses: LegacyStatusConfig[];
}

/**
 * Configuración heredada en `.backlog/backlog.yaml` anterior a `loomwork.yaml` v1.
 */
export interface LegacyBacklogConfig {
  version: number;
  project: {
    name: string;
    ticketPrefix: string;
  };
  phases: PhaseConfig[];
  statuses: LegacyStatusConfig[];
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
    projectTitle?: string;
    fieldIds: Record<string, string>;
  };
}
