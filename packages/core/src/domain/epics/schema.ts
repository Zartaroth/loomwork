import { z } from 'zod';
import {
  EpicHistoryActionSchema,
  EpicIdSchema,
  EpicStatusSchema,
  IsoTimestampSchema,
  ActorNameSchema,
  TicketCreatedSchema,
  TicketPhaseSchema,
} from '../shared/index.ts';

export const EpicHistoryEntrySchema = z.object({
  at: IsoTimestampSchema,
  by: ActorNameSchema,
  action: EpicHistoryActionSchema,
  from: EpicStatusSchema.optional(),
  to: EpicStatusSchema.optional(),
  reason: z.string().min(1).optional(),
});

export const EpicGithubRefSchema = z.object({
  issue: z.number().int().positive(),
});

export const EpicFrontmatterSchema = z.object({
  id: EpicIdSchema,
  title: z.string().trim().min(1, 'The epic title cannot be empty.'),
  phase: TicketPhaseSchema.optional(),
  sdd: z.string().trim().min(1).nullable().optional(),
  status: EpicStatusSchema,
  github: EpicGithubRefSchema.nullable().optional(),
  created: TicketCreatedSchema,
  history: z
    .array(EpicHistoryEntrySchema)
    .min(1, 'The epic history must contain at least one entry.'),
});
