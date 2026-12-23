import { getTemplateSource, listTemplates, type TemplateId } from '../sources/index.ts';
import { MissingTemplateVariableError } from './errors.ts';
import { GOAL_PLACEHOLDER, TEMPLATE_VARIABLES, type TemplateVars } from './variables.ts';

const PLACEHOLDER = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

export interface RenderOptions {
  /** `es` selects Spanish; any other value, or none, renders English. */
  readonly language?: string | null;
  readonly vars: Partial<TemplateVars>;
}

export interface RenderedTemplate {
  readonly path: TemplateId;
  readonly content: string;
}

function lookupVariable(
  vars: Partial<TemplateVars>,
  name: string,
  language: string | null | undefined,
): string | undefined {
  if (name === 'goal') {
    const goal = vars.goal?.trim() ?? '';
    return goal === '' ? GOAL_PLACEHOLDER[language === 'es' ? 'es' : 'en'] : goal;
  }
  return (TEMPLATE_VARIABLES as readonly string[]).includes(name)
    ? vars[name as keyof TemplateVars]
    : undefined;
}

export function renderTemplate(id: TemplateId, options: RenderOptions): string {
  const source = getTemplateSource(id, options.language);
  const missing = new Set<string>();
  const content = source.replace(PLACEHOLDER, (match, name: string) => {
    const value = lookupVariable(options.vars, name, options.language);
    if (value === undefined) {
      missing.add(name);
      return match;
    }
    return value;
  });
  if (missing.size > 0) {
    throw new MissingTemplateVariableError(id, [...missing]);
  }
  return content;
}

export function renderAll(options: RenderOptions): readonly RenderedTemplate[] {
  return listTemplates().map((id) => ({ path: id, content: renderTemplate(id, options) }));
}
