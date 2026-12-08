import { z } from 'zod';
import {
  ConfigProjectSchema,
  EpicHistoryActionSchema,
  EpicIdSchema,
  EpicStatusSchema,
  GithubConfigSchema,
  HistoryActionSchema,
  HistoryRuleVersionSchema,
  IsoTimestampSchema,
  PhasesArraySchema,
  PlainObjectSchema,
  RosterEntrySchema,
  StatusesArraySchema,
  TicketAreaSchema,
  TicketAssigneeSchema,
  TicketGithubRefSchema,
  TicketIdSchema,
  TicketPhaseSchema,
  TicketPrefixSchema,
  TicketPrioritySchema,
  TicketSizeSchema,
  TicketStatusSchema,
  TicketTypeSchema,
} from '../shared/index.ts';
import {
  LEGACY_ACTOR_NAMES,
  LEGACY_ACTOR_ROLES,
  LEGACY_AGENT_NAMES,
  LEGACY_SPANISH_STATUSES,
} from './legacy-types.ts';

export const LegacySpanishStatusSchema = z.enum(LEGACY_SPANISH_STATUSES);

const LegacyStatusesArraySchema = z.array(
  z.object({
    id: LegacySpanishStatusSchema,
    column: z.string().trim().min(1),
    description: z.string().trim().min(1),
  }),
);

export const LegacyAgentNameSchema = z.enum(LEGACY_AGENT_NAMES);
export const LegacyActorNameSchema = z.enum(LEGACY_ACTOR_NAMES);
export const LegacyActorRoleSchema = z.enum(LEGACY_ACTOR_ROLES);

export const LegacyTicketCreatedSchema = z.object({
  at: IsoTimestampSchema,
  by: LegacyActorNameSchema,
});

export const LegacyHistoryEntrySchema = z.object({
  at: IsoTimestampSchema,
  by: LegacyActorNameSchema,
  action: HistoryActionSchema,
  from: TicketStatusSchema.optional(),
  to: TicketStatusSchema.optional(),
  reason: z.string().min(1).optional(),
  pr: z.number().int().positive().optional(),
  rules: HistoryRuleVersionSchema.optional(),
});

export const TicketCommentSchema = z.object({
  at: IsoTimestampSchema,
  by: LegacyActorNameSchema,
  text: z.string().min(1),
});

export const LegacyEpicHistoryEntrySchema = z.object({
  at: IsoTimestampSchema,
  by: LegacyActorNameSchema,
  action: EpicHistoryActionSchema,
  from: EpicStatusSchema.optional(),
  to: EpicStatusSchema.optional(),
  reason: z.string().min(1).optional(),
});

export const EpicFrontmatterV3Schema = z.object({
  id: EpicIdSchema,
  title: z.string().trim().min(1, 'The epic title cannot be empty.'),
  phase: TicketPhaseSchema.optional(),
  sdd: z.string().trim().min(1).nullable().optional(),
  status: EpicStatusSchema,
  created: LegacyTicketCreatedSchema,
  history: z
    .array(LegacyEpicHistoryEntrySchema)
    .min(1, 'The epic history must contain at least one entry.'),
});

export const TicketFrontmatterV3Schema = z.object({
  id: TicketIdSchema,
  epic: EpicIdSchema.optional(),
  title: z.string().trim().min(1, 'The ticket title cannot be empty.'),
  type: TicketTypeSchema,
  phase: TicketPhaseSchema,
  area: z.array(TicketAreaSchema),
  agent: LegacyAgentNameSchema,
  size: TicketSizeSchema,
  priority: TicketPrioritySchema,
  status: TicketStatusSchema,
  deps: z.array(TicketIdSchema),
  parent: TicketIdSchema.nullable(),
  assignee: TicketAssigneeSchema.nullable(),
  branch: z.string().trim().min(1).nullable(),
  pr: z.number().int().positive().nullable(),
  github: TicketGithubRefSchema.nullable(),
  created: LegacyTicketCreatedSchema,
  history: z.array(LegacyHistoryEntrySchema).min(1, 'The history must contain at least one entry.'),
});

export const TicketFrontmatterV2Schema = TicketFrontmatterV3Schema.extend({
  comments: z.array(TicketCommentSchema).default([]),
});

export const LegacyRosterSchema = z
  .object({
    orchestrator: RosterEntrySchema,
    builder: RosterEntrySchema,
    solver: RosterEntrySchema,
    runner: RosterEntrySchema,
  })
  .strict();

const LegacyFieldsConfigSchema = z.object({
  types: z.array(TicketTypeSchema).min(1),
  areas: z.array(TicketAreaSchema).min(1),
  agents: z.array(LegacyAgentNameSchema).min(1),
  sizes: z.array(TicketSizeSchema).min(1),
  priorities: z.array(TicketPrioritySchema).min(1),
});

const LegacyRolesDescriptionSchema = z.strictObject({
  titular: z.string().trim().min(1),
  opus: z.string().trim().min(1),
  worker: z.string().trim().min(1),
  sistema: z.string().trim().min(1),
});

export const BacklogConfigV3Schema = z.strictObject({
  schemaVersion: z.literal(3),
  project: ConfigProjectSchema,
  phases: PhasesArraySchema,
  statuses: StatusesArraySchema,
  fields: LegacyFieldsConfigSchema,
  roles: LegacyRolesDescriptionSchema,
  roster: LegacyRosterSchema,
  github: GithubConfigSchema,
  orca: PlainObjectSchema.default({}),
  wip: PlainObjectSchema.optional(),
  dor: PlainObjectSchema.optional(),
  tdd: PlainObjectSchema.optional(),
});

export const BacklogConfigV2Schema = z.strictObject({
  schemaVersion: z.literal(2),
  project: ConfigProjectSchema,
  phases: PhasesArraySchema,
  statuses: StatusesArraySchema,
  fields: LegacyFieldsConfigSchema,
  roles: LegacyRolesDescriptionSchema,
  roster: LegacyRosterSchema,
  github: GithubConfigSchema,
  orca: PlainObjectSchema.default({}),
  wip: PlainObjectSchema.optional(),
  dor: PlainObjectSchema.optional(),
  tdd: PlainObjectSchema.optional(),
});

export const BacklogConfigV1Schema = z.strictObject({
  schemaVersion: z.literal(1),
  project: ConfigProjectSchema,
  phases: PhasesArraySchema,
  statuses: LegacyStatusesArraySchema,
  fields: LegacyFieldsConfigSchema,
  roles: LegacyRolesDescriptionSchema,
  roster: LegacyRosterSchema,
  github: GithubConfigSchema,
  orca: PlainObjectSchema.default({}),
  wip: PlainObjectSchema.optional(),
  dor: PlainObjectSchema.optional(),
  tdd: PlainObjectSchema.optional(),
});

export const LegacyBacklogConfigSchema = z.object({
  version: z.number().int().positive(),
  project: z.object({
    name: z.string().trim().min(1),
    ticketPrefix: TicketPrefixSchema,
  }),
  phases: PhasesArraySchema,
  statuses: LegacyStatusesArraySchema,
  fields: LegacyFieldsConfigSchema,
  roles: LegacyRolesDescriptionSchema,
  github: GithubConfigSchema,
});
