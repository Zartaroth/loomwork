/** Repo-relative target paths of every template, in the order they are listed. */
export const TEMPLATE_IDS = [
  'AGENTS.md',
  'docs/constitution.md',
  'docs/decisions/0000-template.md',
  'docs/decisions/README.md',
  'docs/lessons.md',
  'docs/sdd/01-vision-and-scope.md',
  'docs/sdd/02-architecture.md',
  'docs/sdd/03-delivery-plan.md',
  'docs/sdd/README.md',
] as const;

export type TemplateId = (typeof TEMPLATE_IDS)[number];

export function listTemplates(): readonly TemplateId[] {
  return TEMPLATE_IDS;
}
