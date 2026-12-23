import { stringify } from 'yaml';
import type { EmbeddedSkill } from '../../embedded/index.ts';

const REFERENCE_LINK = /\]\(references\/([A-Za-z0-9._-]+)\.md(?:#[^)]*)?\)/g;

/** Anchor of the inlined section for a reference, for example `reference-tdd`. */
function anchorOf(name: string): string {
  return `reference-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

/** The skill body with its references appended as sections and links pointing at them. */
export function inlineReferences(skill: EmbeddedSkill): string {
  const sections = skill.references.map(
    (ref) => `## Reference: ${ref.name}\n\n${ref.content.trim()}\n`,
  );
  const body = [skill.body.trim(), ...sections].join('\n\n');
  return `${body.replace(REFERENCE_LINK, (_match, name: string) => `](#${anchorOf(name)})`)}\n`;
}

/** A `---` YAML frontmatter block with the given fields, in order. */
export function frontmatterBlock(fields: Readonly<Record<string, unknown>>): string {
  return `---\n${stringify(fields, { lineWidth: 0 })}---\n`;
}
