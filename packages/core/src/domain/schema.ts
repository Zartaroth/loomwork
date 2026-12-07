import { z } from 'zod';
import {
  ACTOR_NAMES,
  ACTOR_ROLES,
  AGENT_NAMES,
  HISTORY_ACTIONS,
  TICKET_PRIORITIES,
  TICKET_SIZES,
  TICKET_STATUSES,
  TICKET_TYPES,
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
export const HistoryActionSchema = z.enum(HISTORY_ACTIONS);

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
});

export const TicketCommentSchema = z.object({
  at: IsoTimestampSchema,
  by: ActorNameSchema,
  text: z.string().min(1),
});

/**
 * Esquema Zod completo del frontmatter YAML de un ticket (§2.2).
 */
export const TicketFrontmatterSchema = z.object({
  id: TicketIdSchema,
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
  comments: z.array(TicketCommentSchema),
});

export const PhaseConfigSchema = z.object({
  id: PhaseIdSchema,
  name: z.string().trim().min(1),
  description: z.string().trim().min(1),
});

/**
 * Esquema Zod de la configuración global en `.backlog/backlog.yaml`.
 */
export const BacklogConfigSchema = z.object({
  version: z.number().int().positive(),
  project: z.object({
    name: z.string().trim().min(1),
    ticketPrefix: TicketPrefixSchema,
  }),
  phases: z
    .array(PhaseConfigSchema)
    .min(1, 'Debe declararse al menos una fase.')
    .refine((phases) => new Set(phases.map((p) => p.id)).size === phases.length, {
      message: 'Los ids de fase no pueden repetirse.',
    }),
  statuses: z.array(
    z.object({
      id: TicketStatusSchema,
      column: z.string().trim().min(1),
      description: z.string().trim().min(1),
    }),
  ),
  fields: z.object({
    types: z.array(TicketTypeSchema).min(1),
    areas: z.array(TicketAreaSchema).min(1),
    agents: z.array(AgentNameSchema).min(1),
    sizes: z.array(TicketSizeSchema).min(1),
    priorities: z.array(TicketPrioritySchema).min(1),
  }),
  roles: z.record(ActorRoleSchema, z.string().trim().min(1)),
  github: z.object({
    owner: z.string().trim().min(1).nullable(),
    repo: z.string().trim().min(1).nullable(),
    projectNumber: z.number().int().positive().nullable(),
    projectId: z.string().trim().min(1).nullable(),
    fieldIds: z.record(z.string(), z.string()),
  }),
});
