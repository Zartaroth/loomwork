import type { RosterEntry, RosterSubstitute } from '@loomwork/core';

export interface EntryChanges {
  readonly model?: string;
  readonly effort?: string;
}

/** A tool name as the roster stores it: trimmed and lower case. */
export function normalizeToolName(tool: string): string {
  return tool.trim().toLowerCase();
}

/** The substitutes that remain once `tool` is the role's own tool; `undefined` when none do. */
function withoutTool(
  fallback: readonly RosterSubstitute[] | undefined,
  tool: string,
): RosterSubstitute[] | undefined {
  const rest = (fallback ?? []).filter((item) => normalizeToolName(item.tool) !== tool);
  return rest.length > 0 ? rest : undefined;
}

/**
 * The entry after `roster set`. The model and the effort belong to a brand: they are kept only
 * when the tool does not change (and may then be replaced by the flags), and a tool that
 * changes starts with the flags alone. The substitutes are not about a brand, so they stay.
 */
export function nextEntry(
  current: RosterEntry,
  toolInput: string,
  changes: EntryChanges,
): RosterEntry {
  const tool = normalizeToolName(toolInput);
  const sameTool = normalizeToolName(current.tool) === tool;
  const model = changes.model ?? (sameTool ? current.model : undefined);
  const effort = changes.effort ?? (sameTool ? current.effort : undefined);
  const fallback = withoutTool(current.fallback, tool);
  return {
    tool,
    ...(model === undefined ? {} : { model }),
    ...(effort === undefined ? {} : { effort }),
    ...(fallback === undefined ? {} : { fallback }),
  };
}

/**
 * The first substitute of `entry` that `isInstalled` accepts, and the list without it: the ones
 * skipped because they are not installed keep their place.
 */
export function firstInstalledSubstitute(
  entry: RosterEntry,
  isInstalled: (tool: string) => boolean,
): { readonly chosen: RosterSubstitute; readonly rest: RosterSubstitute[] } | null {
  const list = entry.fallback ?? [];
  const index = list.findIndex((item) => isInstalled(item.tool));
  const chosen = list[index];
  return chosen === undefined
    ? null
    : { chosen, rest: [...list.slice(0, index), ...list.slice(index + 1)] };
}

/** What the roster remembers of an entry that gets replaced: tool, model and effort. */
export function asSubstitute(entry: RosterEntry): RosterSubstitute {
  return {
    tool: entry.tool,
    ...(entry.model === undefined ? {} : { model: entry.model }),
    ...(entry.effort === undefined ? {} : { effort: entry.effort }),
  };
}

/**
 * The entry that applying a substitute leaves: its own fields, the other substitutes in their
 * places, and the AI it replaces at the end, so going back needs no memory.
 */
export function entryFromSubstitute(
  chosen: RosterSubstitute,
  rest: readonly RosterSubstitute[],
  replaced: RosterEntry,
): RosterEntry {
  const tool = normalizeToolName(chosen.tool);
  const fallback =
    normalizeToolName(replaced.tool) === tool ? [...rest] : [...rest, asSubstitute(replaced)];
  return {
    tool,
    ...(chosen.model === undefined ? {} : { model: chosen.model }),
    ...(chosen.effort === undefined ? {} : { effort: chosen.effort }),
    ...(fallback.length > 0 ? { fallback } : {}),
  };
}
