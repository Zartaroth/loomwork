import { z } from 'zod';
import {
  ActorNameSchema,
  EpicIdSchema,
  HistoryActionSchema,
  HistoryRuleVersionSchema,
  IsoTimestampSchema,
  TicketAreaSchema,
  TicketAssigneeSchema,
  TicketCreatedSchema,
  TicketGithubRefSchema,
  TicketIdSchema,
  TicketPhaseSchema,
  TicketPrioritySchema,
  TicketRoleSchema,
  TicketSizeSchema,
  TicketStatusSchema,
  TicketTypeSchema,
} from '../shared/index.ts';
import { TicketTddSchema } from '../tdd/index.ts';
import {
  HISTORY_ACTION_FORMAT_REGEX,
  isKnownHistoryAction,
  type ForeignHistoryEntry,
} from './history-entry.ts';
import type { HistoryEntry } from './types.ts';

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

export const TicketImportedFromSchema = z.object({
  issue: z.number().int().positive(),
  url: z.string().trim().min(1),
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
  importedFrom: TicketImportedFromSchema.optional(),
  tdd: TicketTddSchema.optional(),
  created: TicketCreatedSchema,
  history: z.array(HistoryEntrySchema).min(1, 'The history must contain at least one entry.'),
});
