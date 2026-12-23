import { readFileSync } from 'node:fs';

declare const __LOOMWORK_NODE_RANGE__: string | undefined;

const FALLBACK_RANGE = '>=22';

/** `engines.node` of the CLI package: injected into the bundle, read from package.json in dev. */
export function requiredNodeRange(): string {
  if (typeof __LOOMWORK_NODE_RANGE__ === 'string' && __LOOMWORK_NODE_RANGE__.length > 0) {
    return __LOOMWORK_NODE_RANGE__;
  }
  try {
    const pkgUrl = new URL('../../package.json', import.meta.url);
    const pkg = JSON.parse(readFileSync(pkgUrl, 'utf8')) as { engines?: { node?: string } };
    return pkg.engines?.node ?? FALLBACK_RANGE;
  } catch {
    return FALLBACK_RANGE;
  }
}
