import { listEmbeddedSkills } from '../embedded/index.ts';
import { generatedHeader } from './header.ts';
import { DEFAULT_MERGE_RULE, mergeSentence, type MergeRule } from './merge-rule.ts';
import { OUTPUT_PATHS } from './paths.ts';

export const AGENTS_BLOCK_BEGIN = '<!-- loomwork:agents:begin -->';
export const AGENTS_BLOCK_END = '<!-- loomwork:agents:end -->';

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|');
}

/** The generated content between the markers: header, workflow summary, skills table. */
export function renderBlockBody(merge: MergeRule = DEFAULT_MERGE_RULE): string {
  const rows = listEmbeddedSkills().map(
    (skill) => `| \`${skill.name}\` | ${escapeCell(skill.description)} |`,
  );
  return [
    generatedHeader('@loomwork/agents'),
    '',
    'Work is tracked as tickets in `.loomwork/`, driven only through the `loomwork` CLI.',
    'Read your ticket, plan, write failing tests first, build, verify with evidence, and',
    'report; ask instead of guessing, and never edit `.loomwork/` by hand.',
    '',
    mergeSentence(merge),
    '',
    'Loomwork skills, installed for each configured tool; load the one that matches your task:',
    '',
    '| Skill | When to use it |',
    '| --- | --- |',
    ...rows,
  ].join('\n');
}

/**
 * Fills the `loomwork:agents` block of `existing` and nothing else. Without markers the
 * block is appended at the end. Text outside the markers is never touched.
 */
export function applyAgentsMdBlock(existing: string, merge?: MergeRule): string {
  const block = `${AGENTS_BLOCK_BEGIN}\n${renderBlockBody(merge)}\n${AGENTS_BLOCK_END}`;
  const begin = existing.indexOf(AGENTS_BLOCK_BEGIN);
  const end = existing.indexOf(AGENTS_BLOCK_END);
  if (begin !== -1 && end > begin) {
    return `${existing.slice(0, begin)}${block}${existing.slice(end + AGENTS_BLOCK_END.length)}`;
  }
  const separator = existing === '' || existing.endsWith('\n') ? '\n' : '\n\n';
  return `${existing}${separator}${block}\n`;
}

export const AGENTS_MD_PATH = OUTPUT_PATHS.agentsMd;
