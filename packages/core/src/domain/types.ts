import type { ForeignHistoryEntry } from './history-entry.ts';
import type { TddConfigInput, TicketTdd } from './tdd-types.ts';
export {
  TDD_POLICY_VALUES,
  type TddConfigInput,
  type TddPolicyValue,
  type TddTypePolicyInput,
  type TicketTdd,
  type TicketTddRed,
  type TicketTddUnlock,
  type TicketTddVerified,
} from './tdd-types.ts';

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

export {
  LEGACY_ACTOR_NAMES,
  LEGACY_ACTOR_ROLES,
  LEGACY_AGENT_NAMES,
  type BacklogConfigV1,
  type BacklogConfigV2,
  type BacklogConfigV3,
  type LegacyActorName,
  type LegacyActorRole,
  type LegacyAgentName,
  type LegacyBacklogConfig,
  type LegacyEpicHistoryEntry,
  type LegacyHistoryEntry,
  type TicketComment,
  type TicketFrontmatterV2,
  type TicketFrontmatterV3,
} from './legacy-types.ts';

/**
 * Tiers de worker por defecto en el roster (`orchestrator` y `owner` no son tiers de worker).
 */
export const DEFAULT_ROSTER_TIERS = ['builder', 'solver', 'runner'] as const;

/**
 * Claves de roster por defecto en `loomwork.yaml`.
 */
export const ROSTER_ROLES = ['orchestrator', 'builder', 'solver', 'runner'] as const;
export type RosterRole = string;

/**
 * Rol asignable a un ticket: cualquier clave del roster o `owner`.
 */
export type TicketRole = string;

/**
 * Actores que pueden quedar registrados en `created.by`, `history[].by` y entradas de `## Log`.
 */
export type ActorName = 'owner' | 'orchestrator' | 'system' | `worker:${string}`;

/**
 * Roles de autorización reconocidos por la matriz de permisos (§4.4).
 */
export const ACTOR_ROLES = ['owner', 'orchestrator', 'worker', 'system'] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];

/**
 * Regla que decidió la identidad del actor llamante.
 */
export type ActorResolutionRule =
  'worktree' | 'orca-worker' | 'env' | 'orca-session' | 'main-checkout' | 'override' | 'system';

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

export function isTicketStatus(value: unknown): value is TicketStatus {
  return typeof value === 'string' && (TICKET_STATUSES as readonly string[]).includes(value);
}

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
  'red',
  'verify',
  'unlock-test',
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
  worktree?: string | null;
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
 * Entrada individual del historial inmutable de un ticket: una acción conocida
 * con sus campos tipados o una acción escrita por un Loomwork más nuevo.
 */
export type HistoryEntry = KnownHistoryEntry | ForeignHistoryEntry;

/**
 * Entrada de historial con una acción conocida y sus campos tipados.
 */
export interface KnownHistoryEntry {
  at: string;
  by: ActorName;
  action: HistoryAction;
  from?: TicketStatus;
  to?: TicketStatus;
  reason?: string;
  pr?: number;
  rules?: HistoryRuleVersion;
  /** `true` cuando el Owner forzó la transición por encima de un límite (p. ej. WIP). */
  forced?: true;
}

export interface TicketFrontmatter {
  id: TicketId;
  epic?: EpicId;
  title: string;
  type: TicketType;
  phase: TicketPhase;
  area: TicketArea[];
  critical?: boolean;
  role: TicketRole;
  size: TicketSize;
  priority: TicketPriority;
  status: TicketStatus;
  deps: TicketId[];
  parent: TicketId | null;
  assignee: TicketAssignee | null;
  branch: string | null;
  pr: number | null;
  github: TicketGithubRef | null;
  tdd?: TicketTdd;
  created: TicketCreated;
  history: HistoryEntry[];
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
  tier: string | null;
  actor: ActorName;
  ownedTicketId: TicketId | null;
  rule: ActorResolutionRule;
  worktree: string | null;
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
 * Entrada individual del roster en `loomwork.yaml`.
 */
export interface RosterEntry {
  tool: string;
  model?: string;
  effort?: string;
}

/**
 * Asignación de herramienta y modelo para cada clave del roster (`orchestrator` y tiers de worker).
 */
export type RosterConfig = Record<RosterRole, RosterEntry>;

/**
 * Configuración global en `.loomwork/loomwork.yaml` (esquema v4).
 */
export interface BacklogConfig {
  schemaVersion: 4;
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
  wip?: WipConfigInput;
  dor?: DorConfigInput;
  tdd?: TddConfigInput;
}

/**
 * Sección `dor` de `loomwork.yaml` (§4.5): cada clave es opcional y toma su valor por defecto.
 */
export interface DorConfigInput {
  requiredSections?: string[];
  requireAcceptanceIds?: boolean;
  bugNeedsRegressionTest?: boolean;
}

/**
 * Sección `wip` de `loomwork.yaml` (§4.6): cada clave es opcional y toma su valor por defecto.
 */
export interface WipConfigInput {
  maxActive?: number;
  maxActivePerActor?: number;
}

export type LoomworkConfig = BacklogConfig;
