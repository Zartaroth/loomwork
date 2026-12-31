import type { SupportedStatusLanguage } from '@loomwork/core';
import type { InterfaceLanguageSetting } from './types.ts';

/**
 * Normalizes a host interface language setting (`'auto'`, `'en'`, or `'es'`).
 */
export function normalizeInterfaceLanguage(raw: unknown): InterfaceLanguageSetting | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'auto' || normalized === 'en' || normalized === 'es') {
    return normalized;
  }
  return null;
}

/**
 * Extracts a supported UI language (`'en'` or `'es'`) from a BCP-47 locale tag,
 * returning `null` for absent or unsupported locales so callers can fall back to `project.language`.
 */
export function resolveLocaleLanguage(locale?: string | null): SupportedStatusLanguage | null {
  if (typeof locale !== 'string') {
    return null;
  }
  const base = locale.trim().toLowerCase().split(/[-_]/)[0];
  if (base === 'es' || base === 'en') {
    return base;
  }
  return null;
}

/**
 * Resolves the effective interface language from the host setting (`auto` / `en` / `es`),
 * the host/browser locale, and the project's `project.language` fallback.
 */
export function resolveInterfaceLanguage(options: {
  setting?: InterfaceLanguageSetting | string | null;
  hostLocale?: string | null;
  projectLanguage?: string | null;
}): SupportedStatusLanguage {
  const explicit = normalizeInterfaceLanguage(options.setting);
  if (explicit === 'en' || explicit === 'es') {
    return explicit;
  }
  const fromLocale = resolveLocaleLanguage(options.hostLocale);
  if (fromLocale) {
    return fromLocale;
  }
  return resolveLocaleLanguage(options.projectLanguage) ?? 'en';
}
