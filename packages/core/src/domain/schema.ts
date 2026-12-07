import { z } from 'zod';
import {
  BacklogConfigV1Schema,
  BacklogConfigV2Schema,
  BacklogConfigV3Schema,
  EpicFrontmatterV3Schema,
  LegacyActorNameSchema,
  LegacyActorRoleSchema,
  LegacyAgentNameSchema,
  LegacyBacklogConfigSchema,
  LegacyEpicHistoryEntrySchema,
  LegacyHistoryEntrySchema,
  LegacyRosterSchema,
  LegacyTicketCreatedSchema,
  TicketCommentSchema,
  TicketFrontmatterV2Schema,
  TicketFrontmatterV3Schema,
} from './legacy-schema.ts';
import {
  BCP47_LANGUAGE_REGEX,
  ConfigProjectSchema,
  EPIC_ID_REGEX,
  EpicHistoryActionSchema,
  EpicIdSchema,
  EpicStatusSchema,
  GithubConfigSchema,
  HistoryActionSchema,
  HistoryRuleVersionSchema,
  IsoTimestampSchema,
  LanguageSchema,
  LegacySpanishStatusSchema,
  PhaseConfigSchema,
  PhaseIdSchema,
  PhasesArraySchema,
  PlainObjectSchema,
  RosterEntrySchema,
  StatusesArraySchema,
  TICKET_AREA_REGEX,
  TICKET_ID_REGEX,
  TICKET_PREFIX_REGEX,
  TicketAreaSchema,
  TicketAssigneeSchema,
  TicketGithubRefSchema,
  TicketIdSchema,
  TicketPhaseSchema,
  TicketPrioritySchema,
  TicketSizeSchema,
  TicketStatusSchema,
  TicketTypeSchema,
} from './schema-shared.ts';
import { ACTOR_ROLES, type ActorName } from './types.ts';

export {
  BCP47_LANGUAGE_REGEX,
  BacklogConfigV1Schema,
  BacklogConfigV2Schema,
  BacklogConfigV3Schema,
  EPIC_ID_REGEX,
  EpicFrontmatterV3Schema,
  EpicHistoryActionSchema,
  EpicIdSchema,
  EpicStatusSchema,
  HistoryActionSchema,
  HistoryRuleVersionSchema,
  LanguageSchema,
  LegacyActorNameSchema,
  LegacyActorRoleSchema,
  LegacyAgentNameSchema,
  LegacyBacklogConfigSchema,
  LegacyEpicHistoryEntrySchema,
  LegacyHistoryEntrySchema,
  LegacyRosterSchema,
  LegacySpanishStatusSchema,
  LegacyTicketCreatedSchema,
  PhaseConfigSchema,
  PhaseIdSchema,
  RosterEntrySchema,
  TICKET_AREA_REGEX,
  TICKET_ID_REGEX,
  TICKET_PREFIX_REGEX,
  TicketAreaSchema,
  TicketAssigneeSchema,
  TicketCommentSchema,
  TicketFrontmatterV2Schema,
  TicketFrontmatterV3Schema,
  TicketGithubRefSchema,
  TicketIdSchema,
  TicketPhaseSchema,
  TicketPrioritySchema,
  TicketSizeSchema,
  TicketStatusSchema,
  TicketTypeSchema,
};

export const ROSTER_KEY_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ACTOR_NAME_REGEX = /^(?:owner|orchestrator|system|worker:[a-z0-9]+(?:-[a-z0-9]+)*)$/;

export function isValidActorName(value: string): value is ActorName {
  return ACTOR_NAME_REGEX.test(value);
}

export const TicketRoleSchema = z
  .string()
  .trim()
  .regex(ROSTER_KEY_REGEX, 'El rol debe estar en minúsculas y en kebab-case (p. ej. builder).');

export const ActorNameSchema = z
  .string()
  .regex(
    ACTOR_NAME_REGEX,
    'El actor debe ser owner, orchestrator, system o worker:<tier> (en kebab-case).',
  )
  .transform((value) => value as ActorName);

export const ActorRoleSchema = z.enum(ACTOR_ROLES);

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
  forced: z.literal(true).optional(),
});

export const EpicHistoryEntrySchema = z.object({
  at: IsoTimestampSchema,
  by: ActorNameSchema,
  action: EpicHistoryActionSchema,
  from: EpicStatusSchema.optional(),
  to: EpicStatusSchema.optional(),
  reason: z.string().min(1).optional(),
});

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

export const TicketFrontmatterSchema = z.object({
  id: TicketIdSchema,
  epic: EpicIdSchema.optional(),
  title: z.string().trim().min(1, 'El título del ticket no puede estar vacío.'),
  type: TicketTypeSchema,
  phase: TicketPhaseSchema,
  area: z.array(TicketAreaSchema),
  role: TicketRoleSchema,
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

export const RosterSchema = z
  .record(TicketRoleSchema, RosterEntrySchema)
  .refine((roster) => 'orchestrator' in roster, {
    message: 'El roster debe definir el rol "orchestrator".',
  })
  .refine((roster) => !('owner' in roster) && !('system' in roster) && !('worker' in roster), {
    message: 'El roster no puede usar las claves reservadas "owner", "system" ni "worker".',
  });

const FieldsConfigSchema = z.object({
  types: z.array(TicketTypeSchema).min(1),
  areas: z.array(TicketAreaSchema).min(1),
  sizes: z.array(TicketSizeSchema).min(1),
  priorities: z.array(TicketPrioritySchema).min(1),
});

const RolesDescriptionSchema = z.strictObject({
  owner: z.string().trim().min(1),
  orchestrator: z.string().trim().min(1),
  worker: z.string().trim().min(1),
  system: z.string().trim().min(1),
});

const SpecHeadingKeySchema = z
  .string()
  .trim()
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Cada sección de dor.requiredSections va en kebab-case (p. ej. done-when).',
  );

/**
 * Sección `dor` (§4.5). Todas las claves son opcionales: las ausentes toman su valor por defecto.
 */
export const DorConfigSchema = z.strictObject({
  requiredSections: z.array(SpecHeadingKeySchema).optional(),
  requireAcceptanceIds: z.boolean().optional(),
  bugNeedsRegressionTest: z.boolean().optional(),
});

/**
 * Sección `wip` (§4.6). Todas las claves son opcionales: las ausentes toman su valor por defecto.
 */
export const WipConfigSchema = z.strictObject({
  maxActive: z.number().int().positive().optional(),
  maxActivePerActor: z.number().int().positive().optional(),
});

export const BacklogConfigSchema = z.strictObject({
  schemaVersion: z.literal(4),
  project: ConfigProjectSchema,
  phases: PhasesArraySchema,
  statuses: StatusesArraySchema,
  fields: FieldsConfigSchema,
  roles: RolesDescriptionSchema,
  roster: RosterSchema,
  github: GithubConfigSchema,
  orca: PlainObjectSchema.default({}),
  wip: WipConfigSchema.optional(),
  dor: DorConfigSchema.optional(),
  tdd: PlainObjectSchema.optional(),
});

export const LoomworkConfigSchema = BacklogConfigSchema;
