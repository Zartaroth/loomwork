/**
 * Colors allowed by the GitHub Projects v2 GraphQL API for single-select options.
 */
export type ProjectOptionColor =
  'GRAY' | 'BLUE' | 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED' | 'PINK' | 'PURPLE';

export interface GitHubLabel {
  name: string;
  color: string;
  description: string;
}

export interface GitHubMilestone {
  number: number;
  title: string;
  description: string | null;
  state: 'open' | 'closed';
}

export interface GitHubSingleSelectOption {
  id: string;
  name: string;
  color: ProjectOptionColor;
  description: string;
}

export interface GitHubSingleSelectOptionInput {
  id?: string;
  name: string;
  color: ProjectOptionColor;
  description: string;
}

export type GitHubProjectField =
  | {
      id: string;
      name: string;
      dataType: 'SINGLE_SELECT';
      options: readonly GitHubSingleSelectOption[];
    }
  | {
      id: string;
      name: string;
      dataType: 'TEXT';
    };

export interface GitHubProjectSummary {
  id: string;
  number: number;
  title: string;
  linkedRepoIds: readonly string[];
}

export type GitHubProjectItemFieldValue =
  | {
      fieldId: string;
      fieldName: string;
      kind: 'single_select';
      optionId: string | null;
      name: string | null;
    }
  | {
      fieldId: string;
      fieldName: string;
      kind: 'text';
      text: string | null;
    };

export interface GitHubProjectItem {
  id: string;
  issueNumber: number | null;
  issueNodeId: string | null;
  fieldValues: readonly GitHubProjectItemFieldValue[];
}

export interface GitHubProjectDetails {
  id: string;
  number: number;
  title: string;
  fields: readonly GitHubProjectField[];
  items: readonly GitHubProjectItem[];
}

export interface GitHubIssue {
  number: number;
  nodeId: string;
  title: string;
  body: string;
  state: 'open' | 'closed';
  stateReason: 'completed' | 'not_planned' | 'reopened' | null;
  labels: readonly string[];
  milestoneNumber: number | null;
}

export interface GitHubSubIssueRef {
  number: number;
  nodeId: string;
}

export interface GitHubIssueCreateInput {
  title: string;
  body: string;
  labels: readonly string[];
  milestoneNumber: number | null;
}

export interface GitHubIssueUpdateInput {
  title?: string;
  body?: string;
  state?: 'open' | 'closed';
  stateReason?: 'completed' | 'not_planned' | 'reopened';
  labels?: readonly string[];
  milestoneNumber?: number | null;
}

export interface GitHubPullRequest {
  number: number;
  state: 'open' | 'closed';
  merged: boolean;
  mergedAt: string | null;
  url: string;
}

/**
 * GitHub integration port (REST + GraphQL Projects v2) for read-only sync.
 */
export interface GitHubPort {
  getRepositoryNodeId(owner: string, repo: string): Promise<string>;
  listLabels(owner: string, repo: string): Promise<GitHubLabel[]>;
  createLabel(owner: string, repo: string, label: GitHubLabel): Promise<GitHubLabel>;
  updateLabel(
    owner: string,
    repo: string,
    label: GitHubLabel,
    currentName?: string,
  ): Promise<GitHubLabel>;

  listMilestones(owner: string, repo: string): Promise<GitHubMilestone[]>;
  createMilestone(
    owner: string,
    repo: string,
    input: { title: string; description: string },
  ): Promise<GitHubMilestone>;
  updateMilestone(
    owner: string,
    repo: string,
    milestoneNumber: number,
    patch: { title?: string; description?: string; state?: 'open' | 'closed' },
  ): Promise<GitHubMilestone>;

  findUserProjectByTitle(owner: string, title: string): Promise<GitHubProjectSummary | null>;
  createUserProject(
    owner: string,
    title: string,
    repositoryId: string,
  ): Promise<GitHubProjectSummary>;
  linkProjectToRepository(projectId: string, repositoryId: string): Promise<void>;
  getProjectDetails(projectId: string): Promise<GitHubProjectDetails>;
  createProjectField(input: {
    projectId: string;
    name: string;
    dataType: 'SINGLE_SELECT' | 'TEXT';
    options?: readonly GitHubSingleSelectOptionInput[];
  }): Promise<GitHubProjectField>;
  updateProjectField(input: {
    fieldId: string;
    name: string;
    options?: readonly GitHubSingleSelectOptionInput[];
  }): Promise<GitHubProjectField>;

  listIssues(owner: string, repo: string): Promise<GitHubIssue[]>;
  createIssue(owner: string, repo: string, input: GitHubIssueCreateInput): Promise<GitHubIssue>;
  updateIssue(
    owner: string,
    repo: string,
    issueNumber: number,
    patch: GitHubIssueUpdateInput,
  ): Promise<GitHubIssue>;

  listSubIssues(
    owner: string,
    repo: string,
    parentIssueNumber: number,
  ): Promise<GitHubSubIssueRef[]>;
  addSubIssue(
    owner: string,
    repo: string,
    parentIssueNodeId: string,
    subIssueNodeId: string,
    options?: { replaceParent?: boolean },
  ): Promise<void>;
  removeSubIssue(
    owner: string,
    repo: string,
    parentIssueNodeId: string,
    subIssueNodeId: string,
  ): Promise<void>;

  addIssueToProject(projectId: string, issueNodeId: string): Promise<string>;
  updateProjectItemFieldValue(input: {
    projectId: string;
    itemId: string;
    fieldId: string;
    value: { singleSelectOptionId: string } | { text: string };
  }): Promise<void>;

  getPullRequest(owner: string, repo: string, prNumber: number): Promise<GitHubPullRequest | null>;
}
