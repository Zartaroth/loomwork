import { z } from 'zod';
import {
  ActorNameSchema,
  GIT_SHA_REGEX,
  GitShaSchema,
  IsoTimestampSchema,
  RepoRelativePathSchema,
  TicketAreaSchema,
} from '../shared/index.ts';
import { TDD_POLICY_VALUES } from './tdd-types.ts';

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
