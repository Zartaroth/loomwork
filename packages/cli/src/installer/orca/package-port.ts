import { packageOrcaPlugin } from '../../commands/orca/index.ts';
import type { OrcaPort } from './types.ts';

/** The real packaging, through the same code as `loomwork orca package`. */
export function createOrcaPort(): OrcaPort {
  return {
    packagePlugin: ({ root, outDir }) => {
      const result = packageOrcaPlugin({ callerCwd: root, out: outDir });
      return {
        id: result.id,
        version: result.version,
        outDir: result.outDir,
        capabilities: result.capabilities,
      };
    },
  };
}
