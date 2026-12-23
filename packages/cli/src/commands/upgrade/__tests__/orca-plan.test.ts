import { describe, expect, it } from 'vitest';
import { makeFakeMachine } from '../../../installer/__tests__/fake-tools.ts';
import type { OrcaPort } from '../../../installer/orca/index.ts';
import { planOrcaUpgrade } from '../orca-plan.ts';

function portWithVersion(version: string): OrcaPort {
  return {
    packagePlugin: ({ outDir }) => ({ id: 'loomwork', version, outDir, capabilities: [] }),
  };
}

describe('LW-0052 AC2: the upgrade reinstalls the plugin when its version changed', () => {
  it('plans a reinstall when the packaged manifest is newer than the installed plugin', async () => {
    const machine = makeFakeMachine({ installedPlugins: ['loomwork'] });
    const upgrade = await planOrcaUpgrade(machine.env, portWithVersion('1.1.0'));
    expect(upgrade.change).toEqual({ from: '1.0.0', to: '1.1.0' });
  });

  it('plans nothing when the versions are equal', async () => {
    const machine = makeFakeMachine({ installedPlugins: ['loomwork'] });
    const upgrade = await planOrcaUpgrade(machine.env, portWithVersion('1.0.0'));
    expect(upgrade.change).toBeNull();
  });
});
