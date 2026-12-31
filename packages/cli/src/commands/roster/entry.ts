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

/** The first substitute of `entry` that `isInstalled` accepts, with the ones after it. */
export function firstInstalledSubstitute(
  entry: RosterEntry,
  isInstalled: (tool: string) => boolean,
): { readonly chosen: RosterSubstitute; readonly rest: RosterSubstitute[] } | null {
  const list = entry.fallback ?? [];
  const index = list.findIndex((item) => isInstalled(item.tool));
  const chosen = list[index];
  return chosen === undefined ? null : { chosen, rest: list.slice(index + 1) };
}

/** The entry that applying a substitute leaves: its own fields, and the substitutes after it. */
export function entryFromSubstitute(
  chosen: RosterSubstitute,
  rest: readonly RosterSubstitute[],
): RosterEntry {
  return {
    tool: normalizeToolName(chosen.tool),
    ...(chosen.model === undefined ? {} : { model: chosen.model }),
    ...(chosen.effort === undefined ? {} : { effort: chosen.effort }),
    ...(rest.length > 0 ? { fallback: [...rest] } : {}),
  };
}
