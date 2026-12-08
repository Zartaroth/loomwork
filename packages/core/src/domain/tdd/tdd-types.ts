import type { ActorName, TicketSize, TicketType } from '../shared/index.ts';

/**
 * TDD policies allowed per ticket type and size (§9.3).
 */
export const TDD_POLICY_VALUES = ['required', 'optional', 'none'] as const;
export type TddPolicyValue = (typeof TDD_POLICY_VALUES)[number];

/**
 * Result of the last verification of the test contract (`verify`).
 */
export interface TicketTddVerified {
  at: string;
  ok: boolean;
  commit?: string;
}

/**
 * Record of a test unlock approved by the Orchestrator or Owner (`unlock-test`).
 */
export interface TicketTddUnlock {
  file: string;
  reason: string;
  at: string;
  by: ActorName;
}

/**
 * Record of the red commit and who recorded it (§9.2, §9.4).
 */
export interface TicketTddRed {
  sha: string;
  by: ActorName;
  dispatch: string | null;
}

/**
 * TDD contract recorded in the frontmatter of a ticket (§9.2).
 */
export interface TicketTdd {
  red: string | TicketTddRed;
  tests: string[];
  verified?: TicketTddVerified;
  unlocks?: TicketTddUnlock[];
}

/**
 * TDD policy per size for a ticket type in `loomwork.yaml` (§9.3).
 */
export type TddTypePolicyInput = Partial<Record<TicketSize, TddPolicyValue>>;

/**
 * `tdd` section of `loomwork.yaml` (§9.3–§9.5): each key is optional and takes its default value.
 */
export interface TddConfigInput {
  testFilePatterns?: string[];
  criticalAreas?: string[];
  policy?: Partial<Record<TicketType, TddTypePolicyInput>>;
  baseBranch?: string;
  testCommand?: string;
  relatedCommand?: string;
  checks?: Record<string, string[]>;
}
