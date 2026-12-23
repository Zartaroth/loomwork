import { listEmbeddedSkills } from '../../embedded/index.ts';
import { mergeAiderConfig } from '../aider-config.ts';
import { generatedHeader } from '../header.ts';
import { OUTPUT_PATHS } from '../paths.ts';
import type { GeneratedFile } from '../types.ts';
import { inlineReferences } from './inline-references.ts';

/** The skill whose full text goes into the conventions: the one every Aider session needs. */
const INLINED_SKILL = 'loomwork-worker';

function conventions(): string {
  const skills = listEmbeddedSkills();
  const table = skills.map((skill) => `- \`${skill.name}\`: ${skill.description}`);
  const worker = skills.find((skill) => skill.name === INLINED_SKILL);
  return [
    generatedHeader('@loomwork/agents'),
    '',
    '# Loomwork conventions',
    '',
    'The working rules of this repository are in AGENTS.md, which Aider also reads.',
    'Aider loads this file as read-only context and cannot load skills on demand, so only the',
    'worker skill is written out; the others are listed for reference.',
    '',
    'Loomwork skills:',
    '',
    ...table,
    '',
    ...(worker === undefined ? [] : [inlineReferences(worker)]),
  ].join('\n');
}

/**
 * Aider: `CONVENTIONS.md` plus the `read:` entries of `.aider.conf.yml`. The config is
 * merged into the project's own file by the sync engine, which passes it as `existingConfig`.
 */
export function aiderFiles(existingConfig: string | null): GeneratedFile[] {
  // A config that cannot be merged is reported by the sync engine; the file is never written.
  const config = mergeAiderConfig(existingConfig) ?? mergeAiderConfig(null) ?? '';
  return [
    { path: OUTPUT_PATHS.aiderConventions, content: conventions() },
    { path: OUTPUT_PATHS.aiderConfig, content: config },
  ];
}
