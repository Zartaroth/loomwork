import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectOrca, type DetectEnv } from '../../installer/detect/index.ts';
import {
  PLUGIN_ID,
  createOrcaPort,
  describePlugin,
  installPlugin,
  installedPlugin,
  type OrcaPort,
} from '../../installer/orca/index.ts';
import type { PluginChange } from './types.ts';

export interface OrcaUpgrade {
  /** The plugin change to apply, or null when there is nothing to do or Orca is not running. */
  readonly change: PluginChange | null;
  /** Applies the change and returns the lines to print. */
  apply(): Promise<string[]>;
}

const NONE: OrcaUpgrade = { change: null, apply: async () => [] };

/** The version the bundled plugin would have, packaged into a throw-away folder. */
function bundledVersion(port: OrcaPort, root: string): string | null {
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'lw-upgrade-plugin-'));
  try {
    return port.packagePlugin({ root, outDir: path.join(scratch, PLUGIN_ID) }).version;
  } catch {
    return null;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * In Orca mode, the plugin is repackaged and reinstalled when its version changed. Approval
 * stays with the Owner, exactly as in the installer.
 */
export async function planOrcaUpgrade(
  env: DetectEnv,
  port: OrcaPort = createOrcaPort(),
): Promise<OrcaUpgrade> {
  const orca = await detectOrca(env);
  if (!orca.found || !orca.running || orca.command === null) {
    return NONE;
  }
  const command = orca.command;
  const installed = await installedPlugin(env, command);
  const to = installed === null ? null : bundledVersion(port, env.root);
  if (installed === null || to === null || installed.version === to) {
    return NONE;
  }
  return {
    change: { from: installed.version, to },
    apply: async () => describePlugin(await installPlugin({ env, command, port })),
  };
}
