import path from 'node:path';
import type { DetectEnv } from '../detect/index.ts';
import { approvalFingerprint, orcaApproveCommand, requestedAccess } from './approval.ts';
import { collectObjects, runOrca } from './cli.ts';
import type { OrcaPort, PluginOutcome } from './types.ts';

/** The installed plugin id. The `-dev` id is for development only (lesson 2). */
export const PLUGIN_ID = 'loomwork';

/** Where the installer packages the plugin, relative to the repository root. */
export const PLUGIN_CACHE_DIR = path.join('.loomwork-cache', 'orca-plugin', PLUGIN_ID);

/** The `plugin install` exit code that means "the Owner must approve". */
const APPROVAL_EXIT = 3;
export interface PluginSetupInput {
  readonly env: DetectEnv;
  /** The detected Orca command. */
  readonly command: string;
  readonly port: OrcaPort;
}

/** `<publisher>.loomwork` (`local.loomwork` for a folder install). Never the `-dev` plugin. */
function isLoomworkKey(key: unknown): boolean {
  return typeof key === 'string' && (key === PLUGIN_ID || key.endsWith(`.${PLUGIN_ID}`));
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
  const entry = collectObjects(json).find((object) => isLoomworkKey(object.pluginKey));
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
    return {
      status: 'approval-required',
      approveCommand:
        orcaApproveCommand(json, command) ??
        `${command} plugin install ${packaged.outDir} --approve ${approvalFingerprint(json, text)}`,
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
