import type { Step } from './state.ts';

export const SCOPE_HINT = 'gh auth refresh -s project';

/** Step 7: report auth and scope. No project is created in this version. */
export const githubStep: Step = async (state, io) => {
  const github = state.detection?.github;
  if (github === undefined || !github.installed) {
    io.out('! GitHub CLI not found: GitHub Projects sync stays off (optional).');
    return {
      ...state,
      githubHint: 'Install gh (https://cli.github.com) to sync with GitHub Projects.',
    };
  }
  if (!github.authenticated) {
    io.out('! gh is not authenticated. Run `gh auth login` to sync with GitHub Projects.');
    return { ...state, githubHint: 'Run `gh auth login`, then `gh auth refresh -s project`.' };
  }
  if (!github.hasProjectScope) {
    io.out(`! The gh token lacks the "project" scope. Run \`${SCOPE_HINT}\`.`);
    return { ...state, githubHint: `Run \`${SCOPE_HINT}\` to allow GitHub Projects.` };
  }
  io.out('✔ gh is authenticated with the project scope');
  return { ...state, githubHint: null };
};
