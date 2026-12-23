import { describe, expect, it } from 'vitest';
import { HOME, makeDetectEnv } from '../../__tests__/helpers.ts';
import { detectTools } from '../index.ts';

describe('AC3: detection of Windsurf, Aider and Zed (read-only)', () => {
  it('AC3: finds them by binary on PATH', () => {
    const env = makeDetectEnv({
      bins: { windsurf: '/bin/windsurf', aider: '/bin/aider', zed: '/bin/zed' },
    });
    expect(Object.fromEntries(detectTools(env).map((t) => [t.tool, t.via]))).toEqual({
      windsurf: 'binary',
      aider: 'binary',
      zed: 'binary',
    });
  });

  it('AC3: finds them by config folder or file', () => {
    const env = makeDetectEnv({
      root: '/work/demo',
      files: [`${HOME}/.codeium/windsurf`, '/work/demo/.aider.conf.yml', `${HOME}/.config/zed`],
    });
    expect(Object.fromEntries(detectTools(env).map((t) => [t.tool, t.via]))).toEqual({
      windsurf: 'config',
      aider: 'config',
      zed: 'config',
    });
  });
});
