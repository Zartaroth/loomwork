import type { SupportedStatusLanguage } from '@loomwork/core';
import { en } from './en.ts';
import { es } from './es.ts';
import type { PanelStrings } from './types.ts';

export type { InterfaceLanguageSetting, KnownBackendErrorCode, PanelStrings } from './types.ts';
export { en } from './en.ts';
export { es } from './es.ts';
export {
  normalizeInterfaceLanguage,
  resolveInterfaceLanguage,
  resolveLocaleLanguage,
} from './resolve.ts';
export {
  translateBackendError,
  translateDorRuleMessage,
  translateTransitionDescription,
  translateTransitionReason,
} from './translate.ts';

/**
 * Picks the panel UI dictionary for the resolved language (`en` fallback).
 */
export function getPanelStrings(language?: SupportedStatusLanguage | null): PanelStrings {
  return language === 'es' ? es : en;
}
