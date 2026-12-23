import { describe, expect, it } from 'vitest';
import {
  NOT_A_GIT_REPO,
  fakeBacklog,
  makeDetectEnv,
  makeTempRoot,
} from '../../__tests__/helpers.ts';
import { scriptedPort } from '../../__tests__/scripted-port.ts';
import { runInstaller } from '../index.ts';

describe('AC4: output of a failing required check', () => {
  it('AC4: prints each check once in order, then the hint once, and nothing after', async () => {
    const lines: string[] = [];
    await runInstaller({
      detectEnv: makeDetectEnv({ root: makeTempRoot(), run: () => NOT_A_GIT_REPO }),
      flags: { yes: true },
      io: { prompts: scriptedPort(), out: (line) => lines.push(line), backlog: fakeBacklog() },
      nodeRange: '>=22',
    });
    const index = (text: string) => lines.findIndex((line) => line.includes(text));
    const git = index('not a git repository');
    expect(lines.filter((line) => line.includes('not a git repository'))).toHaveLength(1);
    expect(git).toBeLessThan(index('Node'));
    expect(index('Node')).toBeLessThan(index('GitHub CLI'));
    expect(lines.filter((line) => line.includes('git init'))).toHaveLength(1);
    expect(index('git init')).toBeGreaterThan(index('GitHub CLI'));
    expect(lines.filter((line) => line.startsWith('✖'))).toHaveLength(1);
  });
});
