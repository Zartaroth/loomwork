import type { CreateTicketInput } from '@loomwork/core';
import { formatSurvey } from './adopt/index.ts';
import { describeBase } from './base/index.ts';
import type { BaseReport, ModeId, Survey } from './types.ts';

export interface FirstTicketContext {
  readonly mode: ModeId;
  /** Drafted documents the installer just wrote (New). */
  readonly draftFiles: readonly string[];
  readonly base: BaseReport | null;
  readonly survey: Survey | null;
  /** Phase to put the ticket in; omitted when the default phase is kept. */
  readonly phase?: number;
}

function newSpec(context: FirstTicketContext): string {
  return [
    '## Objective',
    '',
    'Complete the constitution and the SDD with the Owner. The installer wrote draft documents; none of them is final.',
    '',
    '## How',
    '',
    'Load the `loomwork-init-docs` skill. Interview the Owner chapter by chapter, replace the drafts, remove `status: draft` from each document the Owner approves, and propose ADRs for the decisions you record.',
    '',
    '## Draft files',
    '',
    ...(context.draftFiles.length === 0
      ? ['- None were written (they already existed).']
      : context.draftFiles.map((file) => `- \`${file}\``)),
  ].join('\n');
}

function baseSpec(context: FirstTicketContext): string {
  return [
    '## Objective',
    '',
    "Reconcile the documents of the base with Loomwork's structure. The base's own `AGENTS.md`, ADRs and docs were kept, and Loomwork's templates were written only where a file was missing.",
    '',
    '## How',
    '',
    'Load the `loomwork-init-docs` skill. Compare what the base brought with `docs/constitution.md` and `docs/sdd/`, keep the base content where it already says the right thing, fill the gaps with the Owner, and record conflicts as questions for the Owner.',
    '',
    `## What the base brought (${context.base?.source ?? 'unknown source'})`,
    '',
    ...(context.base === null ? ['- Nothing was copied.'] : describeBase(context.base)),
  ].join('\n');
}

function adoptSpec(context: FirstTicketContext): string {
  return [
    '## Objective',
    '',
    'Draft the constitution and the SDD from the code of this existing repository. Existing files were not changed; Loomwork templates were written only where a file was missing.',
    '',
    '## How',
    '',
    'Load the `loomwork-adopt` skill to survey, import and organise, then the `loomwork-init-docs` skill to draft the documents with the Owner. Nothing is published or approved without the Owner.',
    '',
    '## Survey',
    '',
    'What the installer found (verify it, it is a first look):',
    '',
    ...(context.survey === null ? ['- No survey.'] : formatSurvey(context.survey)),
  ].join('\n');
}

/** The first ticket of each mode: always for the Orchestrator, type `docs`. */
export function buildFirstTicket(context: FirstTicketContext): CreateTicketInput {
  const common = {
    type: 'docs',
    role: 'orchestrator',
    priority: 'alta',
    ...(context.phase === undefined ? {} : { phase: context.phase }),
  } as const;
  switch (context.mode) {
    case 'new':
      return {
        ...common,
        title: 'Complete the constitution and SDD with the Owner',
        size: 'M',
        spec: newSpec(context),
      };
    case 'base':
      return {
        ...common,
        title: "Reconcile the base docs with Loomwork's structure",
        size: 'M',
        spec: baseSpec(context),
      };
    case 'adopt':
      return {
        ...common,
        title: 'Adopt: draft the constitution and SDD from the code',
        size: 'L',
        spec: adoptSpec(context),
      };
  }
}
