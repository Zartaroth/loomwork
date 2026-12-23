import { detectGithub } from '../detect/index.ts';
import { SCOPE_COMMAND } from '../github/index.ts';
import type { Step } from './state.ts';

export { SCOPE_COMMAND as SCOPE_HINT } from '../github/index.ts';

/** Step 7: gh auth and the `project` scope. The Project itself is created after the write. */
export const githubStep: Step = async (state, io) => {
  if (state.flags.github === false) {
    io.out('- GitHub Projects skipped (--no-github)');
    return { ...state, githubSetup: { status: 'skipped', projectUrl: null } };
  }
  const github = state.detection?.github;
  if (state.detection === null || github === undefined || !github.installed) {
    io.out('! GitHub CLI not found: GitHub Projects sync stays off (optional).');
    return {
      ...state,
      githubHint: 'Install gh (https://cli.github.com) to sync with GitHub Projects.',
      githubSetup: { status: 'unavailable', projectUrl: null },
    };
  }
  if (!github.authenticated) {
    io.out('! gh is not authenticated. Run `gh auth login` to sync with GitHub Projects.');
    return {
      ...state,
      githubHint: `Run \`gh auth login\`, then \`${SCOPE_COMMAND}\`.`,
      githubSetup: { status: 'unavailable', projectUrl: null },
    };
  }
  if (github.hasProjectScope) {
    io.out('✔ gh is authenticated with the project scope');
    return { ...state, githubHint: null, githubSetup: { status: 'ready', projectUrl: null } };
  }
  const printed = {
    ...state,
    githubHint: `Run \`${SCOPE_COMMAND}\` to allow GitHub Projects, then \`loomwork sync --init\`.`,
    githubSetup: { status: 'needs-scope' as const, projectUrl: null },
  };
  const interactive = state.flags.yes !== true && io.github !== undefined;
  const offered =
    interactive &&
    (await io.prompts.confirm({
      id: 'github.refresh',
      message: `The gh token lacks the "project" scope. Run \`${SCOPE_COMMAND}\` now (opens a browser)?`,
      initial: true,
    }));
  if (!offered || io.github === undefined) {
    io.out(
      `! The gh token lacks the "project" scope. Run \`${SCOPE_COMMAND}\` (it opens a browser).`,
    );
    return printed;
  }
  await io.github.refreshScope();
  const refreshed = await detectGithub(state.detectEnv);
  if (!refreshed.hasProjectScope) {
    io.out(`! The "project" scope is still missing. Run \`${SCOPE_COMMAND}\` and try again.`);
    return { ...printed, detection: { ...state.detection, github: refreshed } };
  }
  io.out('✔ gh now has the project scope');
  return {
    ...state,
    githubHint: null,
    detection: { ...state.detection, github: refreshed },
    githubSetup: { status: 'ready', projectUrl: null },
  };
};
