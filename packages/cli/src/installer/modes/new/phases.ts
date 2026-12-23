import type { PhaseConfig } from '@loomwork/core';

/** "Build, Ship" → ["Build", "Ship"]; empty means "decide later". */
export function parsePhases(raw: string): string[] {
  return raw
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
}

/** Phase ids start at 1: `0` stays free for a backlog column. */
export function toPhaseConfigs(names: readonly string[]): PhaseConfig[] {
  return names.map((name, index) => ({
    id: index + 1,
    name,
    description: `Phase ${index + 1}: ${name}`,
  }));
}
