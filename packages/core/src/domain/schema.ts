import { z } from 'zod';
import {
  ACTOR_NAMES,
  ACTOR_ROLES,
  AGENT_NAMES,
  EPIC_HISTORY_ACTIONS,
  EPIC_STATUSES,
  HISTORY_ACTIONS,
  LEGACY_SPANISH_STATUSES,
  TICKET_PRIORITIES,
  TICKET_SIZES,
  TICKET_STATUSES,
  TICKET_TYPES,
  type EpicId,
  type TicketId,
} from './types.ts';

/**
 * Prefijo de ticket válido (`project.ticketPrefix`): mayúsculas y dígitos, 2–10 caracteres.
 */
export const TICKET_PREFIX_REGEX = /^[A-Z][A-Z0-9]{1,9}$/;

/**
 * Forma genérica de un identificador `<PREFIJO>-NNNN`. Que el prefijo sea el del backlog
 * concreto se comprueba contra su configuración (véase `config-rules.ts`).
 */
export const TICKET_ID_REGEX = /^[A-Z][A-Z0-9]{1,9}-\d{4,}$/;

/**
 * Forma de un identificador de épica `EPIC-<nn>` (>= 2 dígitos).
 */
export const EPIC_ID_REGEX = /^EPIC-\d{2,}$/;

/**
 * Esquema Zod para la forma `EPIC-<nn>`.
 */
export const EpicIdSchema = z
  .string()
  .regex(
    EPIC_ID_REGEX,
    'El identificador de épica debe tener el formato EPIC-<nn> (p. ej. EPIC-01).',
  )
  .transform((value) => value as EpicId);

export const EpicStatusSchema = z.enum(EPIC_STATUSES);
export const EpicHistoryActionSchema = z.enum(EPIC_HISTORY_ACTIONS);

/**
 * Un área es kebab-case en minúsculas (`core`, `board-ui`).
 */
export const TICKET_AREA_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Esquema Zod para la forma `<PREFIJO>-NNNN`.
 */
export const TicketIdSchema = z
  .string()
  .regex(TICKET_ID_REGEX, 'El identificador debe tener el formato <PREFIJO>-NNNN (p. ej. LW-0007).')
  .transform((value) => value as TicketId);

export const TicketPrefixSchema = z
  .string()
  .regex(
    TICKET_PREFIX_REGEX,
    'ticketPrefix debe cumplir ^[A-Z][A-Z0-9]{1,9}$ (p. ej. LW): prefijo en mayúsculas de 2 a 10 caracteres.',
  );

const IsoTimestampSchema = z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
  message: 'La fecha debe ser un timestamp ISO 8601 válido.',
});

export const TicketTypeSchema = z.enum(TICKET_TYPES);
export const TicketAreaSchema = z
  .string()
  .regex(TICKET_AREA_REGEX, 'El área debe estar en minúsculas y en kebab-case (p. ej. board-ui).');
export const AgentNameSchema = z.enum(AGENT_NAMES);
export const ActorNameSchema = z.enum(ACTOR_NAMES);
export const ActorRoleSchema = z.enum(ACTOR_ROLES);
export const TicketSizeSchema = z.enum(TICKET_SIZES);
export const TicketPrioritySchema = z.enum(TICKET_PRIORITIES);
export const TicketStatusSchema = z.enum(TICKET_STATUSES);
export const LegacySpanishStatusSchema = z.enum(LEGACY_SPANISH_STATUSES);
export const HistoryActionSchema = z.enum(HISTORY_ACTIONS);
export const HistoryRuleVersionSchema = z.literal('v1');

export const PhaseIdSchema = z.number().int().nonnegative();

export const TicketPhaseSchema = PhaseIdSchema.nullable();

export const TicketAssigneeSchema = z.object({
  dispatch: z.string().min(1).nullable(),
  session: z.string().min(1).nullable(),
});

export const TicketGithubRefSchema = z.object({
  issue: z.number().int().positive(),
  item: z.string().min(1).nullable().default(null),
});

export const TicketCreatedSchema = z.object({
  at: IsoTimestampSchema,
  by: ActorNameSchema,
});

export const HistoryEntrySchema = z.object({
  at: IsoTimestampSchema,
  by: ActorNameSchema,
  action: HistoryActionSchema,
  from: TicketStatusSchema.optional(),
  to: TicketStatusSchema.optional(),
  reason: z.string().min(1).optional(),
  pr: z.number().int().positive().optional(),
  rules: HistoryRuleVersionSchema.optional(),
});

export const TicketCommentSchema = z.object({
  at: IsoTimestampSchema,
  by: ActorNameSchema,
  text: z.string().min(1),
});

export const EpicHistoryEntrySchema = z.object({
  at: IsoTimestampSchema,
  by: ActorNameSchema,
  action: EpicHistoryActionSchema,
  from: EpicStatusSchema.optional(),
  to: EpicStatusSchema.optional(),
  reason: z.string().min(1).optional(),
});

/**
 * Esquema Zod completo del frontmatter YAML de una épica (`epics/EPIC-<nn>.md`).
 */
export const EpicFrontmatterSchema = z.object({
  id: EpicIdSchema,
  title: z.string().trim().min(1, 'El título de la épica no puede estar vacío.'),
  phase: TicketPhaseSchema.optional(),
  sdd: z.string().trim().min(1).nullable().optional(),
  status: EpicStatusSchema,
  created: TicketCreatedSchema,
  history: z
    .array(EpicHistoryEntrySchema)
    .min(1, 'El historial de la épica debe contener al menos una entrada.'),
});

/**
 * Esquema Zod completo del frontmatter YAML de un ticket (esquema v3).
 */
export const TicketFrontmatterSchema = z.object({
  id: TicketIdSchema,
  epic: EpicIdSchema.optional(),
  title: z.string().trim().min(1, 'El título del ticket no puede estar vacío.'),
  type: TicketTypeSchema,
  phase: TicketPhaseSchema,
  area: z.array(TicketAreaSchema),
  agent: AgentNameSchema,
  size: TicketSizeSchema,
  priority: TicketPrioritySchema,
  status: TicketStatusSchema,
  deps: z.array(TicketIdSchema),
  parent: TicketIdSchema.nullable(),
  assignee: TicketAssigneeSchema.nullable(),
  branch: z.string().trim().min(1).nullable(),
  pr: z.number().int().positive().nullable(),
  github: TicketGithubRefSchema.nullable(),
  created: TicketCreatedSchema,
  history: z.array(HistoryEntrySchema).min(1, 'El historial debe contener al menos una entrada.'),
});

/**
 * Esquema Zod del frontmatter de ticket v1/v2 (con `comments`).
 */
export const TicketFrontmatterV2Schema = TicketFrontmatterSchema.extend({
  comments: z.array(TicketCommentSchema).default([]),
});

export const PhaseConfigSchema = z.object({
  id: PhaseIdSchema,
  name: z.string().trim().min(1),
  description: z.string().trim().min(1),
});

/**
 * Etiqueta de idioma BCP 47 (p. ej. `en`, `es`, `en-US`, `pt-BR`).
 */
export const BCP47_LANGUAGE_REGEX = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{1,8})*$/;

export const LanguageSchema = z
  .string()
  .trim()
  .regex(
    BCP47_LANGUAGE_REGEX,
    'project.language debe ser una etiqueta BCP 47 válida (p. ej. "en", "es", "en-US").',
  )
  .default('en');

const PlainObjectSchema = z
  .record(z.string(), z.unknown())
  .refine((value) => !Array.isArray(value), {
    message: 'Debe ser un objeto YAML.',
  });

export const RosterEntrySchema = z
  .object({
    tool: z
      .string({ error: 'El campo "tool" es obligatorio en cada entrada del roster.' })
      .trim()
      .min(1, 'El campo "tool" no puede estar vacío.'),
    model: z.string().trim().min(1).optional(),
    effort: z.string().trim().min(1).optional(),
  })
  .strict();

export const RosterSchema = z
  .object({
    orchestrator: RosterEntrySchema,
    builder: RosterEntrySchema,
    solver: RosterEntrySchema,
    runner: RosterEntrySchema,
  })
  .strict();

const PhasesArraySchema = z
  .array(PhaseConfigSchema)
  .min(1, 'Debe declararse al menos una fase.')
  .refine((phases) => new Set(phases.map((p) => p.id)).size === phases.length, {
    message: 'Los ids de fase no pueden repetirse.',
  });

const StatusesArraySchema = z.array(
  z.object({
    id: TicketStatusSchema,
    column: z.string().trim().min(1),
    description: z.string().trim().min(1),
  }),
);

const LegacyStatusesArraySchema = z.array(
  z.object({
    id: LegacySpanishStatusSchema,
    column: z.string().trim().min(1),
    description: z.string().trim().min(1),
  }),
);

const FieldsConfigSchema = z.object({
  types: z.array(TicketTypeSchema).min(1),
  areas: z.array(TicketAreaSchema).min(1),
  agents: z.array(AgentNameSchema).min(1),
  sizes: z.array(TicketSizeSchema).min(1),
  priorities: z.array(TicketPrioritySchema).min(1),
});

const GithubConfigSchema = z.object({
  owner: z.string().trim().min(1).nullable(),
  repo: z.string().trim().min(1).nullable(),
  projectNumber: z.number().int().positive().nullable(),
  projectId: z.string().trim().min(1).nullable(),
  projectTitle: z.string().trim().min(1).optional(),
  fieldIds: z.record(z.string(), z.string()),
});

const ConfigProjectSchema = z.strictObject({
  name: z.string().trim().min(1),
  ticketPrefix: TicketPrefixSchema,
  language: LanguageSchema,
});

/**
 * Esquema Zod de la configuración global en `.loomwork/loomwork.yaml` (v3).
 */
export const BacklogConfigSchema = z.strictObject({
  schemaVersion: z.literal(3),
  project: ConfigProjectSchema,
  phases: PhasesArraySchema,
  statuses: StatusesArraySchema,
  fields: FieldsConfigSchema,
  roles: z.record(ActorRoleSchema, z.string().trim().min(1)),
  roster: RosterSchema,
  github: GithubConfigSchema,
  orca: PlainObjectSchema.default({}),
  wip: PlainObjectSchema.optional(),
  dor: PlainObjectSchema.optional(),
  tdd: PlainObjectSchema.optional(),
});

export const LoomworkConfigSchema = BacklogConfigSchema;

/**
 * Esquema Zod de la configuración `.loomwork/loomwork.yaml` v2 (antes de secciones de ticket).
 */
export const BacklogConfigV2Schema = z.strictObject({
  schemaVersion: z.literal(2),
  project: ConfigProjectSchema,
  phases: PhasesArraySchema,
  statuses: StatusesArraySchema,
  fields: FieldsConfigSchema,
  roles: z.record(ActorRoleSchema, z.string().trim().min(1)),
  roster: RosterSchema,
  github: GithubConfigSchema,
  orca: PlainObjectSchema.default({}),
  wip: PlainObjectSchema.optional(),
  dor: PlainObjectSchema.optional(),
  tdd: PlainObjectSchema.optional(),
});

/**
 * Esquema Zod de la configuración `.loomwork/loomwork.yaml` v1 (antes de estados en inglés).
 */
export const BacklogConfigV1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  project: ConfigProjectSchema,
  phases: PhasesArraySchema,
  statuses: LegacyStatusesArraySchema,
  fields: FieldsConfigSchema,
  roles: z.record(ActorRoleSchema, z.string().trim().min(1)),
  roster: RosterSchema,
  github: GithubConfigSchema,
  orca: PlainObjectSchema.default({}),
  wip: PlainObjectSchema.optional(),
  dor: PlainObjectSchema.optional(),
  tdd: PlainObjectSchema.optional(),
});

/**
 * Esquema Zod de la configuración heredada `.backlog/backlog.yaml`.
 */
export const LegacyBacklogConfigSchema = z.object({
  version: z.number().int().positive(),
  project: z.object({
    name: z.string().trim().min(1),
    ticketPrefix: TicketPrefixSchema,
  }),
  phases: PhasesArraySchema,
  statuses: LegacyStatusesArraySchema,
  fields: FieldsConfigSchema,
  roles: z.record(ActorRoleSchema, z.string().trim().min(1)),
  github: GithubConfigSchema,
});
