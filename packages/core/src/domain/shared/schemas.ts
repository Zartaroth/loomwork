import { z } from 'zod';
import {
  ACTOR_ROLES,
  EPIC_HISTORY_ACTIONS,
  EPIC_STATUSES,
  HISTORY_ACTIONS,
  TICKET_PRIORITIES,
  TICKET_SIZES,
  TICKET_STATUSES,
  TICKET_TYPES,
  type ActorName,
  type EpicId,
  type TicketId,
} from './types.ts';

export const TICKET_PREFIX_REGEX = /^[A-Z][A-Z0-9]{1,9}$/;
export const TICKET_ID_REGEX = /^[A-Z][A-Z0-9]{1,9}-\d{4,}$/;
export const EPIC_ID_REGEX = /^EPIC-\d{2,}$/;
export const TICKET_AREA_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const BCP47_LANGUAGE_REGEX = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{1,8})*$/;
export const ROSTER_KEY_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ACTOR_NAME_REGEX = /^(?:owner|orchestrator|system|worker:[a-z0-9]+(?:-[a-z0-9]+)*)$/;
export const GIT_SHA_REGEX = /^[0-9a-f]{7,64}$/i;

export function isValidActorName(value: string): value is ActorName {
  return ACTOR_NAME_REGEX.test(value);
}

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

export const EpicIdSchema = z
  .string()
  .regex(EPIC_ID_REGEX, 'The epic id must have the format EPIC-<nn> (e.g. EPIC-01).')
  .transform((value) => value as EpicId);

export const EpicStatusSchema = z.enum(EPIC_STATUSES);
export const EpicHistoryActionSchema = z.enum(EPIC_HISTORY_ACTIONS);

export const TicketIdSchema = z
  .string()
  .regex(TICKET_ID_REGEX, 'The identifier must have the format <PREFIX>-NNNN (e.g. LW-0007).')
  .transform((value) => value as TicketId);

export const TicketPrefixSchema = z
  .string()
  .regex(
    TICKET_PREFIX_REGEX,
    'ticketPrefix must match ^[A-Z][A-Z0-9]{1,9}$ (e.g. LW): an uppercase prefix of 2 to 10 characters.',
  );

export const IsoTimestampSchema = z.string().refine((value) => !Number.isNaN(Date.parse(value)), {
  message: 'The date must be a valid ISO 8601 timestamp.',
});

export const TicketTypeSchema = z.enum(TICKET_TYPES);
export const TicketAreaSchema = z
  .string()
  .regex(TICKET_AREA_REGEX, 'The area must be lowercase kebab-case (e.g. board-ui).');
export const TicketSizeSchema = z.enum(TICKET_SIZES);
export const TicketPrioritySchema = z.enum(TICKET_PRIORITIES);
export const TicketStatusSchema = z.enum(TICKET_STATUSES);
export const HistoryActionSchema = z.enum(HISTORY_ACTIONS);
export const HistoryRuleVersionSchema = z.literal('v1');
export const PhaseIdSchema = z.number().int().nonnegative();
export const TicketPhaseSchema = PhaseIdSchema.nullable();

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

export const TicketAssigneeSchema = z.object({
  dispatch: z.string().min(1).nullable(),
  session: z.string().min(1).nullable(),
  worktree: z.string().min(1).nullable().optional(),
});

export const TicketGithubRefSchema = z.object({
  issue: z.number().int().positive(),
  item: z.string().min(1).nullable().default(null),
});

export const RepoRelativePathSchema = z.string().trim().refine(isValidRepoRelativePath, {
  message: 'The path must be relative to the repository (no "/", "./" or "..").',
});

export const GitShaSchema = z
  .string()
  .regex(GIT_SHA_REGEX, 'The commit SHA must be hexadecimal (7-64 characters).');

export const PhaseConfigSchema = z.object({
  id: PhaseIdSchema,
  name: z.string().trim().min(1),
  description: z.string().trim().min(1),
});

export const LanguageSchema = z
  .string()
  .trim()
  .regex(
    BCP47_LANGUAGE_REGEX,
    'project.language must be a valid BCP 47 tag (e.g. "en", "es", "en-US").',
  )
  .default('en');

export const PlainObjectSchema = z
  .record(z.string(), z.unknown())
  .refine((value) => !Array.isArray(value), {
    message: 'Must be a YAML object.',
  });

export const RosterSubstituteSchema = z
  .object({
    tool: z
      .string({ error: 'The "tool" field is required in every roster entry.' })
      .trim()
      .min(1, 'The "tool" field cannot be empty.'),
    model: z.string().trim().min(1).optional(),
    effort: z.string().trim().min(1).optional(),
  })
  .strict();

export const RosterEntrySchema = RosterSubstituteSchema.extend({
  fallback: z.array(RosterSubstituteSchema).min(1, 'A fallback list needs an entry.').optional(),
}).strict();

export const PhasesArraySchema = z
  .array(PhaseConfigSchema)
  .min(1, 'At least one phase must be declared.')
  .refine((phases) => new Set(phases.map((p) => p.id)).size === phases.length, {
    message: 'Phase ids cannot be repeated.',
  });

export const StatusesArraySchema = z.array(
  z.object({
    id: TicketStatusSchema,
    column: z.string().trim().min(1),
    description: z.string().trim().min(1),
  }),
);

export const GithubConfigSchema = z.object({
  owner: z.string().trim().min(1).nullable(),
  repo: z.string().trim().min(1).nullable(),
  projectNumber: z.number().int().positive().nullable(),
  projectId: z.string().trim().min(1).nullable(),
  projectTitle: z.string().trim().min(1).optional(),
  fieldIds: z.record(z.string(), z.string()),
});

export const ConfigProjectSchema = z.strictObject({
  name: z.string().trim().min(1),
  ticketPrefix: TicketPrefixSchema,
  language: LanguageSchema,
});
