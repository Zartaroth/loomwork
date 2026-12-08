import type { SupportedStatusLanguage } from '@loomwork/core';
import { en } from './en.ts';
import { es } from './es.ts';
import type { PanelStrings } from './types.ts';

export type { PanelStrings } from './types.ts';
export { en } from './en.ts';
export { es } from './es.ts';

/**
 * Picks the panel UI dictionary for the resolved snapshot language (`en` fallback).
 */
export function getPanelStrings(language?: SupportedStatusLanguage | null): PanelStrings {
  return language === 'es' ? es : en;
}
