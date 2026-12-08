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
import {
  ACTOR_ROLES,
  TDD_POLICY_VALUES,
  type ActorName,
  type HistoryEntry,
  type TddPolicyValue,
} from './types.ts';
import {
  HISTORY_ACTION_FORMAT_REGEX,
  isKnownHistoryAction,
  type ForeignHistoryEntry,
} from './history-entry.ts';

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
  .regex(ROSTER_KEY_REGEX, 'The role must be lowercase kebab-case (e.g. builder).');

export const ActorNameSchema = z
  .string()
  .regex(
    ACTOR_NAME_REGEX,
    'The actor must be owner, orchestrator, system or worker:<tier> (in kebab-case).',
  )
  .transform((value) => value as ActorName);

export const ActorRoleSchema = z.enum(ACTOR_ROLES);

export const TicketCreatedSchema = z.object({
  at: IsoTimestampSchema,
  by: ActorNameSchema,
});

export const KnownHistoryEntrySchema = z.object({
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

/**
 * Entry with an action this version does not know (written by a newer
 * Loomwork). Only `at`, `by` and the format of `action` are validated; the other
 * fields are kept intact.
 */
export const ForeignHistoryEntrySchema = z
  .looseObject({
    at: IsoTimestampSchema,
    by: ActorNameSchema,
    action: z
      .string()
      .regex(
        HISTORY_ACTION_FORMAT_REGEX,
        'The history action must be lowercase kebab-case (e.g. move).',
      ),
  })
  .transform((entry) => entry as ForeignHistoryEntry);

/**
 * History entry: known actions validate their typed fields; the
 * unknown ones with a valid format are accepted untouched (forward compatibility
 * delante, LW-0030).
 */
export const HistoryEntrySchema = z.unknown().transform((value, ctx): HistoryEntry => {
  const action =
    typeof value === 'object' && value !== null && 'action' in value ? value.action : undefined;
  const foreign = typeof action === 'string' && !isKnownHistoryAction(action);
  const result = foreign
    ? ForeignHistoryEntrySchema.safeParse(value)
    : KnownHistoryEntrySchema.safeParse(value);
  if (result.success) {
    return result.data;
  }
  for (const issue of result.error.issues) {
    ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path, input: value });
  }
  return z.NEVER;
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
  title: z.string().trim().min(1, 'The epic title cannot be empty.'),
  phase: TicketPhaseSchema.optional(),
  sdd: z.string().trim().min(1).nullable().optional(),
  status: EpicStatusSchema,
  created: TicketCreatedSchema,
  history: z
    .array(EpicHistoryEntrySchema)
    .min(1, 'The epic history must contain at least one entry.'),
});

export const GIT_SHA_REGEX = /^[0-9a-f]{7,64}$/i;

export function isValidRepoRelativePath(value: string): boolean {
  if (value.length === 0 || value.includes('\0') || value.includes('\\')) {
    return false;
  }
  if (value.startsWith('/') || value.endsWith('/')) {
    return false;
  }
  const segments = value.split('/');
  return segments.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
}

export const RepoRelativePathSchema = z.string().trim().refine(isValidRepoRelativePath, {
  message: 'The path must be relative to the repository (no "/", "./" or "..").',
});

export const GitShaSchema = z
  .string()
  .regex(GIT_SHA_REGEX, 'The commit SHA must be hexadecimal (7-64 characters).');

export const TicketTddRedRecordSchema = z.object({
  sha: GitShaSchema,
  by: ActorNameSchema,
  dispatch: z.string().trim().min(1).nullable().default(null),
});

export const TicketTddRedSchema = z.union([GitShaSchema, TicketTddRedRecordSchema]);

export const TicketTddVerifiedSchema = z.object({
  at: IsoTimestampSchema,
  ok: z.boolean(),
  commit: z
    .string()
    .regex(GIT_SHA_REGEX, 'The verified commit SHA must be hexadecimal (7-64 characters).')
    .optional(),
});

export const TicketTddUnlockSchema = z.object({
  file: RepoRelativePathSchema,
  reason: z.string().trim().min(1, 'The unlock-test reason cannot be empty.'),
  at: IsoTimestampSchema,
  by: ActorNameSchema,
});

export const TicketTddSchema = z.object({
  red: TicketTddRedSchema,
  tests: z.array(RepoRelativePathSchema),
  verified: TicketTddVerifiedSchema.optional(),
  unlocks: z.array(TicketTddUnlockSchema).optional(),
});

export const TicketFrontmatterSchema = z.object({
  id: TicketIdSchema,
  epic: EpicIdSchema.optional(),
  title: z.string().trim().min(1, 'The ticket title cannot be empty.'),
  type: TicketTypeSchema,
  phase: TicketPhaseSchema,
  area: z.array(TicketAreaSchema),
  critical: z.boolean().optional(),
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
  tdd: TicketTddSchema.optional(),
  created: TicketCreatedSchema,
  history: z.array(HistoryEntrySchema).min(1, 'The history must contain at least one entry.'),
});

export const RosterSchema = z
  .record(TicketRoleSchema, RosterEntrySchema)
  .refine((roster) => 'orchestrator' in roster, {
    message: 'The roster must define the role "orchestrator".',
  })
  .refine((roster) => !('owner' in roster) && !('system' in roster) && !('worker' in roster), {
    message: 'The roster cannot use the reserved keys "owner", "system" or "worker".',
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
    'Each dor.requiredSections entry must be kebab-case (e.g. done-when).',
  );

/**
 * `dor` section (§4.5). All keys are optional: missing ones take their default value.
 */
export const DorConfigSchema = z.strictObject({
  requiredSections: z.array(SpecHeadingKeySchema).optional(),
  requireAcceptanceIds: z.boolean().optional(),
  bugNeedsRegressionTest: z.boolean().optional(),
});

/**
 * `wip` section (§4.6). All keys are optional: missing ones take their default value.
 */
export const WipConfigSchema = z.strictObject({
  maxActive: z.number().int().positive().optional(),
  maxActivePerActor: z.number().int().positive().optional(),
});

export const TddPolicyValueSchema = z.enum(TDD_POLICY_VALUES);

const TddTypePolicySchema = z.strictObject({
  S: TddPolicyValueSchema.optional(),
  M: TddPolicyValueSchema.optional(),
  L: TddPolicyValueSchema.optional(),
  XL: TddPolicyValueSchema.optional(),
});

const TddPolicyMapSchema = z.strictObject({
  feature: TddTypePolicySchema.optional(),
  fix: TddTypePolicySchema.optional(),
  bug: TddTypePolicySchema.optional(),
  chore: TddTypePolicySchema.optional(),
  docs: TddTypePolicySchema.optional(),
  spike: TddTypePolicySchema.optional(),
});

/**
 * `tdd` section (§9.3 and §9.5). All keys are optional: missing ones take their default value.
 */
export const TddConfigSchema = z.strictObject({
  testFilePatterns: z.array(z.string().trim().min(1)).optional(),
  criticalAreas: z.array(TicketAreaSchema).optional(),
  policy: TddPolicyMapSchema.optional(),
  baseBranch: z.string().trim().min(1).optional(),
  testCommand: z.string().trim().min(1).optional(),
  relatedCommand: z.string().trim().min(1).optional(),
  checks: z.record(TicketAreaSchema, z.array(z.string().trim().min(1))).optional(),
});

export type { TddPolicyValue };

export const BacklogConfigSchema = z
  .strictObject({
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
    tdd: TddConfigSchema.optional(),
  })
  .superRefine((config, ctx) => {
    const declaredAreas = new Set(config.fields.areas);
    for (const [index, area] of (config.tdd?.criticalAreas ?? []).entries()) {
      if (!declaredAreas.has(area)) {
        ctx.addIssue({
          code: 'custom',
          path: ['tdd', 'criticalAreas', index],
          message: `The critical area "${area}" in tdd.criticalAreas is not declared in fields.areas (${config.fields.areas.join(', ')}).`,
        });
      }
    }
  });

export const LoomworkConfigSchema = BacklogConfigSchema;
