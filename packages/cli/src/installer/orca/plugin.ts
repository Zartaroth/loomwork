import path from 'node:path';
import type { DetectEnv } from '../detect/index.ts';
import { collectObjects, findString, runOrca } from './cli.ts';
import type { OrcaPort, PluginOutcome } from './types.ts';

/** The installed plugin id. The `-dev` id is for development only (lesson 2). */
export const PLUGIN_ID = 'loomwork';

/** Where the installer packages the plugin, relative to the repository root. */
export const PLUGIN_CACHE_DIR = path.join('.loomwork-cache', 'orca-plugin', PLUGIN_ID);

/** The `plugin install` exit code that means "the Owner must approve". */
const APPROVAL_EXIT = 3;
const ACCESS_KEYS = ['access', 'capabilities', 'grants', 'permissions'] as const;
const FINGERPRINT_KEYS = ['fingerprint', 'approvalFingerprint', 'approve'] as const;

export interface PluginSetupInput {
  readonly env: DetectEnv;
  /** The detected Orca command. */
  readonly command: string;
  readonly port: OrcaPort;
}

function describeAccess(item: unknown): string | null {
  if (typeof item === 'string') {
    return item;
  }
  if (typeof item !== 'object' || item === null) {
    return null;
  }
  const record = item as Record<string, unknown>;
  const name = [record.kind, record.name, record.id].find((v) => typeof v === 'string') as
    string | undefined;
  if (name === undefined) {
    return null;
  }
  return typeof record.reason === 'string' ? `${name} (${record.reason})` : name;
}

function requestedAccess(json: unknown): string[] {
  const lists = collectObjects(json).flatMap((object) =>
    ACCESS_KEYS.map((key) => object[key]).filter(Array.isArray),
  );
  return lists.flat().flatMap((item) => describeAccess(item) ?? []);
}

export interface InstalledPlugin {
  readonly version: string | null;
}

/** The installed `loomwork` plugin, or null. `version` is null when Orca does not report it. */
export async function installedPlugin(
  env: DetectEnv,
  command: string,
): Promise<InstalledPlugin | null> {
  const { result, json } = await runOrca(env, command, ['plugin', 'list', '--json']);
  if (result.code !== 0) {
    return null;
  }
  const entry = collectObjects(json).find((object) => object.id === PLUGIN_ID);
  if (entry === undefined) {
    return null;
  }
  return { version: typeof entry.version === 'string' ? entry.version : null };
}

/**
 * Packages the plugin into the cache folder and installs it. When Orca asks for approval the
 * installer stops there: approving capabilities is the Owner's decision, so it only reports the
 * exact command.
 */
export async function installPlugin(input: PluginSetupInput): Promise<PluginOutcome> {
  const { env, command, port } = input;
  let packaged;
  const outDir = path.join(env.root, PLUGIN_CACHE_DIR);
  try {
    packaged = port.packagePlugin({ root: env.root, outDir });
  } catch (error) {
    return { status: 'failed', reason: (error as Error).message };
  }
  const { result, json } = await runOrca(env, command, [
    'plugin',
    'install',
    packaged.outDir,
    '--json',
  ]);
  if (result.code === 0) {
    return { status: 'installed', version: packaged.version };
  }
  if (result.code === APPROVAL_EXIT) {
    const text = `${result.stdout}\n${result.stderr}`;
    const fingerprint =
      findString(json, FINGERPRINT_KEYS) ??
      /--approve[ =]+(\S+)/.exec(text)?.[1] ??
      '<fingerprint>';
    return {
      status: 'approval-required',
      approveCommand: `${command} plugin install ${packaged.outDir} --approve ${fingerprint}`,
      access: requestedAccess(json),
    };
  }
  const reason = result.stderr.trim() || result.stdout.trim() || `exit code ${result.code}`;
  return { status: 'failed', reason };
}

/** First install: an installed `loomwork` plugin is reported and left alone. */
export async function setupPlugin(input: PluginSetupInput): Promise<PluginOutcome> {
  if ((await installedPlugin(input.env, input.command)) !== null) {
    return { status: 'already-installed' };
  }
  return installPlugin(input);
}
