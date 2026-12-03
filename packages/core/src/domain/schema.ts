import { z } from 'zod';
import {
  ACTOR_NAMES,
  ACTOR_ROLES,
  AGENT_NAMES,
  HISTORY_ACTIONS,
  TICKET_AREAS,
  TICKET_PRIORITIES,
  TICKET_SIZES,
  TICKET_STATUSES,
  TICKET_TYPES,
  type TicketId,
} from './types.ts';

/**
 * Expresión regular oficial para identificadores `FIV-NNNN`.
 */
export const TICKET_ID_REGEX = /^FIV-\d{4,}$/;

/**
 * Esquema Zod para identificadores `FIV-NNNN`.
 */
export const TicketIdSchema = z
  .string()
  .regex(TICKET_ID_REGEX, 'El identificador debe tener el formato FIV-NNNN (p. ej. FIV-0007).')
  .transform((value) => value as TicketId);

const IsoTimestampSchema = z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
  message: 'La fecha debe ser un timestamp ISO 8601 válido.',
});

export const TicketTypeSchema = z.enum(TICKET_TYPES);
export const TicketAreaSchema = z.enum(TICKET_AREAS);
export const AgentNameSchema = z.enum(AGENT_NAMES);
export const ActorNameSchema = z.enum(ACTOR_NAMES);
export const ActorRoleSchema = z.enum(ACTOR_ROLES);
export const TicketSizeSchema = z.enum(TICKET_SIZES);
export const TicketPrioritySchema = z.enum(TICKET_PRIORITIES);
export const TicketStatusSchema = z.enum(TICKET_STATUSES);
export const HistoryActionSchema = z.enum(HISTORY_ACTIONS);

export const TicketPhaseSchema = z
  .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)])
  .nullable();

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

/**
 * Esquema Zod de la configuración global en `.backlog/backlog.yaml`.
 */
export const BacklogConfigSchema = z.object({
  version: z.number().int().positive(),
  project: z.object({
    name: z.string().trim().min(1),
    ticketPrefix: z.string().trim().min(1),
  }),
  phases: z.array(
    z.object({
      id: z.union([
        z.literal(0),
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(5),
      ]),
      name: z.string().trim().min(1),
      description: z.string().trim().min(1),
    }),
  ),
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
