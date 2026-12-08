export * from './core/index.ts';
export * from './domain/index.ts';
export * from './infra/index.ts';
export * from './migrations/index.ts';

export {
  FetchGitHubAdapter,
  resolveGhAuthToken,
  type FetchGitHubAdapterOptions,
} from './github/github-adapter.ts';
export {
  NO_PHASE_OPTION,
  PROJECT_FIELD_NAMES,
  buildDesiredIssueSnapshot,
  buildExpectedProjectFieldSpecs,
  buildExpectedRepoLabels,
  buildTicketLabels,
  computeIssueDiff,
  computeProjectItemFieldUpdates,
  formatIssueBody,
  formatIssueTitle,
  formatPhaseForTicket,
  formatPhaseName,
  formatStatusColumn,
  getExpectedIssueState,
  parseGitHubRemoteUrl,
  resolveGithubProjectTitle,
  type DesiredIssueSnapshot,
  type DesiredProjectFieldUpdate,
  type ProjectFieldKey,
  type ProjectFieldSpec,
} from './github/mapping.ts';
export type {
  GitHubIssue,
  GitHubIssueCreateInput,
  GitHubIssueUpdateInput,
  GitHubLabel,
  GitHubMilestone,
  GitHubPort,
  GitHubProjectDetails,
  GitHubProjectField,
  GitHubProjectItem,
  GitHubProjectItemFieldValue,
  GitHubProjectSummary,
  GitHubPullRequest,
  GitHubSingleSelectOption,
  GitHubSingleSelectOptionInput,
  ProjectOptionColor,
} from './github/port.ts';
export {
  runGithubSync,
  runGithubSyncInit,
  type SyncActionKind,
  type SyncInitResult,
  type SyncOptions,
  type SyncResult,
  type SyncTicketAction,
} from './github/sync.ts';
