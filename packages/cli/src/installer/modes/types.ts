import type { CreateTicketInput, ProposeTicketInput, TicketId } from '@loomwork/core';

export const MODE_IDS = ['new', 'base', 'adopt'] as const;
export type ModeId = (typeof MODE_IDS)[number];

export function isModeId(value: string): value is ModeId {
  return (MODE_IDS as readonly string[]).includes(value);
}

/** What the modes need from the backlog once it exists: the core service, injected. */
export interface TicketsPort {
  create(input: CreateTicketInput): Promise<{ readonly id: TicketId }>;
  propose(input: ProposeTicketInput): Promise<{ readonly id: TicketId }>;
}

/** What the scan of an existing repository found (Adopt mode). */
export interface Survey {
  /** Package manifests at the root (`package.json`, `go.mod`…). */
  readonly manifests: readonly string[];
  /** Human names of the stacks the manifests point to. */
  readonly stack: readonly string[];
  /** README, contributing guide and Markdown under `docs/` (without the ADRs). */
  readonly docs: readonly string[];
  /** Markdown files in the ADR folders. */
  readonly adrs: readonly string[];
  /** `test`, `lint`, `typecheck` and `build` scripts of `package.json`, with their commands. */
  readonly scripts: Readonly<Record<string, string>>;
}

export interface BaseReport {
  readonly source: string;
  readonly copied: readonly string[];
  /** Files the base has that the target already had: left untouched. */
  readonly skipped: readonly string[];
}

export interface TicketsReport {
  /** The first ticket; null when the backlog already existed or there is no tickets port. */
  readonly first: { readonly id: string; readonly title: string } | null;
  readonly imported: ReadonlyArray<{ readonly id: string; readonly issue: number }>;
  readonly pullRequestsSkipped: number;
  /** Why tickets or the import could not be created; the install itself went on. */
  readonly errors: readonly string[];
  /** The Owner asked for the import: the summary repeats the `[ID]` rule. */
  readonly importRequested: boolean;
}
