import { z } from 'zod';
import {
  ConfigProjectSchema,
  GithubConfigSchema,
  PhasesArraySchema,
  PlainObjectSchema,
  RosterEntrySchema,
  StatusesArraySchema,
  TicketAreaSchema,
  TicketPrioritySchema,
  TicketRoleSchema,
  TicketSizeSchema,
  TicketTypeSchema,
} from '../shared/index.ts';
import { TddConfigSchema } from '../tdd/index.ts';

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

export const AgentsConfigSchema = z.strictObject({
  tools: z.array(z.string().min(1)).optional(),
});

export const MERGE_RULES = ['owner', 'orchestrator'] as const;

export const WorkflowConfigSchema = z.strictObject({
  merge: z
    .enum(MERGE_RULES, { error: 'workflow.merge must be "owner" or "orchestrator".' })
    .optional(),
});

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
    agents: AgentsConfigSchema.optional(),
    workflow: WorkflowConfigSchema.optional(),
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
