import { mkdirSync, readdirSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { OUTPUT_PATHS, type GeneratedFile } from '../generator/index.ts';
import { planSync, type PlanInput } from './plan.ts';

export interface SyncOptions extends PlanInput {
  readonly dryRun?: boolean;
  /** Overwrite targets that exist without the generated header. */
  readonly force?: boolean;
}

export interface SyncResult {
  readonly created: readonly string[];
  readonly updated: readonly string[];
  readonly removed: readonly string[];
  readonly unchanged: readonly string[];
  /** Header-less targets left untouched (without `force`). */
  readonly conflicts: readonly string[];
  /** Project files that already import `AGENTS.md`, left untouched even with `force`. */
  readonly kept: readonly string[];
  /** Header-less targets replaced because of `force`. */
  readonly overwritten: readonly string[];
}

export interface CheckResult {
  readonly ok: boolean;
  readonly missing: readonly string[];
  readonly drifted: readonly string[];
  readonly stale: readonly string[];
  readonly conflicts: readonly string[];
}

const paths = (files: readonly GeneratedFile[]): string[] => files.map((file) => file.path);

function writeFile(root: string, file: GeneratedFile): void {
  const target = path.join(root, file.path);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, file.content, 'utf8');
}

function removeFile(root: string, rel: string): void {
  rmSync(path.join(root, rel), { force: true });
  let dir = path.dirname(path.join(root, rel));
  while (dir !== root && readdirSync(dir).length === 0) {
    rmdirSync(dir);
    dir = path.dirname(dir);
  }
}

/** Writes the generated files, replaces drifted ones and removes stale generated files. */
export function syncAgentFiles(options: SyncOptions): SyncResult {
  const plan = planSync(options);
  // An aider config that cannot be merged is the user's: even `force` leaves it.
  const forced =
    options.force === true
      ? plan.conflicts.filter((file) => file.path !== OUTPUT_PATHS.aiderConfig)
      : [];
  if (options.dryRun !== true) {
    for (const file of [...plan.missing, ...plan.drifted, ...forced]) {
      writeFile(options.root, file);
    }
    for (const rel of plan.stale) {
      removeFile(options.root, rel);
    }
  }
  return {
    created: paths(plan.missing),
    updated: paths(plan.drifted),
    removed: [...plan.stale],
    unchanged: paths(plan.unchanged),
    conflicts: paths(plan.conflicts.filter((file) => !forced.includes(file))),
    kept: paths(plan.kept),
    overwritten: paths(forced),
  };
}

/** Writes nothing: lists missing, drifted, stale and conflicting files. */
export function checkAgentFiles(input: PlanInput): CheckResult {
  const plan = planSync(input);
  const missing = paths(plan.missing);
  const drifted = paths(plan.drifted);
  const conflicts = paths(plan.conflicts);
  const stale = [...plan.stale];
  return {
    ok: [missing, drifted, conflicts, stale].every((list) => list.length === 0),
    missing,
    drifted,
    stale,
    conflicts,
  };
}
