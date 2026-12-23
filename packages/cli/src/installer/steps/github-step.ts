import { SCOPE_COMMAND } from '../github/index.ts';
import type { Step } from './state.ts';

export { SCOPE_COMMAND as SCOPE_HINT } from '../github/index.ts';

const RETRY = 'Run `loomwork sync --init` to create the GitHub Project later.';

/**
 * Step 7: gh auth and the `project` scope, and what to do about them. The refresh (it opens a
 * browser) and `sync --init` run after the write, in `external-setup`.
 */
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
  let refresh = false;
  if (github.hasProjectScope) {
    io.out('✔ gh is authenticated with the project scope');
  } else {
    const interactive = state.flags.yes !== true && io.github !== undefined;
    refresh =
      interactive &&
      (await io.prompts.confirm({
        id: 'github.refresh',
        message: `The gh token lacks the "project" scope. Run \`${SCOPE_COMMAND}\` after writing (opens a browser)?`,
        initial: true,
      }));
    if (!refresh) {
      io.out(
        `! The gh token lacks the "project" scope. Run \`${SCOPE_COMMAND}\` (it opens a browser).`,
      );
      return {
        ...state,
        githubHint: `Run \`${SCOPE_COMMAND}\` to allow GitHub Projects, then \`loomwork sync --init\`.`,
        githubSetup: { status: 'needs-scope', projectUrl: null },
      };
    }
  }
  const init =
    io.github !== undefined &&
    (await io.prompts.confirm({
      id: 'github.init',
      message:
        'Create the GitHub Project (fields, labels, milestones and epic issues) after writing?',
      initial: true,
    }));
  if (!init) {
    io.out(`- GitHub Project will not be created. ${RETRY}`);
  }
  return {
    ...state,
    githubHint: init ? null : RETRY,
    external: { ...state.external, githubRefresh: refresh, githubInit: init },
    githubSetup: { status: refresh ? 'needs-scope' : 'ready', projectUrl: null },
  };
};
