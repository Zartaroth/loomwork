import { resolveStatusLanguage, type SupportedStatusLanguage } from '@loomwork/core';
import { TEMPLATE_SOURCES } from '../generated/index.ts';
import type { TemplateId } from './ids.ts';

/** Maps any language tag to a language that has templates; unknown ones become `en`. */
export function resolveTemplateLanguage(language?: string | null): SupportedStatusLanguage {
  return resolveStatusLanguage(language);
}

/** Returns the raw Markdown of a template, with its `{{placeholders}}` untouched. */
export function getTemplateSource(id: TemplateId, language?: string | null): string {
  const resolved = resolveTemplateLanguage(language);
  const source = TEMPLATE_SOURCES[resolved]?.[id];
  if (source === undefined) {
    throw new Error(`Template ${id} is missing for language ${resolved}; run templates build.`);
  }
  return source;
}
