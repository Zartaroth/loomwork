import { BacklogError } from '@loomwork/core';
import {
  addIssueToProjectGql,
  createProjectFieldGql,
  createUserProjectGql,
  fetchRepositoryNodeId,
  findUserProjectByTitleGql,
  getProjectDetailsGql,
  linkProjectToRepositoryGql,
  updateProjectFieldGql,
  updateProjectItemFieldValueGql,
} from './graphql-projects.ts';
import { addSubIssueGql, listSubIssuesGql, removeSubIssueGql } from './graphql-sub-issues.ts';
import {
  GitHubHttpClient,
  resolveGhAuthToken,
  type GitHubHttpClientOptions,
} from './http-client.ts';
import type {
  GitHubIssue,
  GitHubIssueCreateInput,
  GitHubIssueUpdateInput,
  GitHubLabel,
  GitHubMilestone,
  GitHubPort,
  GitHubProjectDetails,
  GitHubProjectField,
  GitHubProjectSummary,
  GitHubPullRequest,
  GitHubSingleSelectOptionInput,
  GitHubSubIssueRef,
} from '../port/index.ts';

export { resolveGhAuthToken };
export type FetchGitHubAdapterOptions = GitHubHttpClientOptions;

interface RawRestIssue {
  number: number;
  node_id: string;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  state_reason?: 'completed' | 'not_planned' | 'reopened' | null;
  labels: Array<{ name?: string } | string>;
  milestone: { number: number } | null;
  pull_request?: unknown;
}

function mapRestIssue(raw: RawRestIssue): GitHubIssue {
  return {
    number: raw.number,
    nodeId: raw.node_id,
    title: raw.title,
    body: raw.body ?? '',
    state: raw.state,
    stateReason: raw.state_reason ?? null,
    labels: raw.labels
      .map((l) => (typeof l === 'string' ? l : (l.name ?? '')))
      .filter((name) => name.length > 0),
    milestoneNumber: raw.milestone ? raw.milestone.number : null,
  };
}

/**
 * Real GitHub adapter using `fetch` over the REST and GraphQL v2 API.
 */
export class FetchGitHubAdapter implements GitHubPort {
  private readonly client: GitHubHttpClient;

  constructor(options: FetchGitHubAdapterOptions = {}) {
    this.client = new GitHubHttpClient(options);
  }

  getRepositoryNodeId(owner: string, repo: string): Promise<string> {
    return fetchRepositoryNodeId(this.client, owner, repo);
  }

  async listLabels(owner: string, repo: string): Promise<GitHubLabel[]> {
    const raw = await this.client.paginateRest<{
      name: string;
      color: string;
      description: string | null;
    }>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/labels`);
    return raw.map((item) => ({
      name: item.name,
      color: item.color.toLowerCase(),
      description: item.description ?? '',
    }));
  }

  async createLabel(owner: string, repo: string, label: GitHubLabel): Promise<GitHubLabel> {
    const created = await this.client.requestRest<{
      name: string;
      color: string;
      description: string | null;
    }>('POST', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/labels`, {
      name: label.name,
      color: label.color.replace(/^#/, ''),
      description: label.description,
    });
    if (!created) {
      throw new BacklogError('GITHUB_ERROR', `Could not create the label "${label.name}".`);
    }
    return {
      name: created.name,
      color: created.color.toLowerCase(),
      description: created.description ?? '',
    };
  }

  async updateLabel(
    owner: string,
    repo: string,
    label: GitHubLabel,
    currentName = label.name,
  ): Promise<GitHubLabel> {
    const updated = await this.client.requestRest<{
      name: string;
      color: string;
      description: string | null;
    }>(
      'PATCH',
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/labels/${encodeURIComponent(currentName)}`,
      {
        ...(currentName !== label.name ? { new_name: label.name } : {}),
        color: label.color.replace(/^#/, ''),
        description: label.description,
      },
    );
    if (!updated) {
      throw new BacklogError('GITHUB_ERROR', `Could not update the label "${label.name}".`);
    }
    return {
      name: updated.name,
      color: updated.color.toLowerCase(),
      description: updated.description ?? '',
    };
  }

  async listMilestones(owner: string, repo: string): Promise<GitHubMilestone[]> {
    const raw = await this.client.paginateRest<{
      number: number;
      title: string;
      description: string | null;
      state: 'open' | 'closed';
    }>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/milestones`, 'state=all');
    return raw.map((m) => ({
      number: m.number,
      title: m.title,
      description: m.description ?? null,
      state: m.state,
    }));
  }

  async createMilestone(
    owner: string,
    repo: string,
    input: { title: string; description: string },
  ): Promise<GitHubMilestone> {
    const created = await this.client.requestRest<{
      number: number;
      title: string;
      description: string | null;
      state: 'open' | 'closed';
    }>('POST', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/milestones`, {
      title: input.title,
      description: input.description,
      state: 'open',
    });
    if (!created) {
      throw new BacklogError('GITHUB_ERROR', `Could not create the milestone "${input.title}".`);
    }
    return {
      number: created.number,
      title: created.title,
      description: created.description ?? null,
      state: created.state,
    };
  }

  async updateMilestone(
    owner: string,
    repo: string,
    milestoneNumber: number,
    patch: { title?: string; description?: string; state?: 'open' | 'closed' },
  ): Promise<GitHubMilestone> {
    const updated = await this.client.requestRest<{
      number: number;
      title: string;
      description: string | null;
      state: 'open' | 'closed';
    }>(
      'PATCH',
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/milestones/${milestoneNumber}`,
      patch,
    );
    if (!updated) {
      throw new BacklogError('GITHUB_ERROR', `Could not update the milestone #${milestoneNumber}.`);
    }
    return {
      number: updated.number,
      title: updated.title,
      description: updated.description ?? null,
      state: updated.state,
    };
  }

  findUserProjectByTitle(owner: string, title: string): Promise<GitHubProjectSummary | null> {
    return findUserProjectByTitleGql(this.client, owner, title);
  }

  createUserProject(
    owner: string,
    title: string,
    repositoryId: string,
  ): Promise<GitHubProjectSummary> {
    return createUserProjectGql(this.client, owner, title, repositoryId);
  }

  linkProjectToRepository(projectId: string, repositoryId: string): Promise<void> {
    return linkProjectToRepositoryGql(this.client, projectId, repositoryId);
  }

  getProjectDetails(projectId: string): Promise<GitHubProjectDetails> {
    return getProjectDetailsGql(this.client, projectId);
  }

  createProjectField(input: {
    projectId: string;
    name: string;
    dataType: 'SINGLE_SELECT' | 'TEXT';
    options?: readonly GitHubSingleSelectOptionInput[];
  }): Promise<GitHubProjectField> {
    return createProjectFieldGql(this.client, input);
  }

  updateProjectField(input: {
    fieldId: string;
    name: string;
    options?: readonly GitHubSingleSelectOptionInput[];
  }): Promise<GitHubProjectField> {
    return updateProjectFieldGql(this.client, input);
  }

  async listIssues(owner: string, repo: string): Promise<GitHubIssue[]> {
    const raw = await this.client.paginateRest<RawRestIssue>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`,
      'state=all',
    );
    return raw.filter((item) => item.pull_request === undefined).map(mapRestIssue);
  }

  async createIssue(
    owner: string,
    repo: string,
    input: GitHubIssueCreateInput,
  ): Promise<GitHubIssue> {
    const created = await this.client.requestRest<RawRestIssue>(
      'POST',
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`,
      {
        title: input.title,
        body: input.body,
        labels: [...input.labels],
        ...(input.milestoneNumber !== null ? { milestone: input.milestoneNumber } : {}),
      },
    );
    if (!created) {
      throw new BacklogError('GITHUB_ERROR', `Could not create the issue "${input.title}".`);
    }
    return mapRestIssue(created);
  }

  async updateIssue(
    owner: string,
    repo: string,
    issueNumber: number,
    patch: GitHubIssueUpdateInput,
  ): Promise<GitHubIssue> {
    const payload: Record<string, unknown> = {};
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.body !== undefined) payload.body = patch.body;
    if (patch.state !== undefined) payload.state = patch.state;
    if (patch.stateReason !== undefined) payload.state_reason = patch.stateReason;
    if (patch.labels !== undefined) payload.labels = [...patch.labels];
    if (patch.milestoneNumber !== undefined) payload.milestone = patch.milestoneNumber;

    const updated = await this.client.requestRest<RawRestIssue>(
      'PATCH',
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${issueNumber}`,
      payload,
    );
    if (!updated) {
      throw new BacklogError('GITHUB_ERROR', `Could not update the issue #${issueNumber}.`);
    }
    return mapRestIssue(updated);
  }

  listSubIssues(
    owner: string,
    repo: string,
    parentIssueNumber: number,
  ): Promise<GitHubSubIssueRef[]> {
    return listSubIssuesGql(this.client, owner, repo, parentIssueNumber);
  }

  addSubIssue(
    _owner: string,
    _repo: string,
    parentIssueNodeId: string,
    subIssueNodeId: string,
    options: { replaceParent?: boolean } = {},
  ): Promise<void> {
    return addSubIssueGql(
      this.client,
      parentIssueNodeId,
      subIssueNodeId,
      options.replaceParent ?? true,
    );
  }

  removeSubIssue(
    _owner: string,
    _repo: string,
    parentIssueNodeId: string,
    subIssueNodeId: string,
  ): Promise<void> {
    return removeSubIssueGql(this.client, parentIssueNodeId, subIssueNodeId);
  }

  addIssueToProject(projectId: string, issueNodeId: string): Promise<string> {
    return addIssueToProjectGql(this.client, projectId, issueNodeId);
  }

  updateProjectItemFieldValue(input: {
    projectId: string;
    itemId: string;
    fieldId: string;
    value: { singleSelectOptionId: string } | { text: string };
  }): Promise<void> {
    return updateProjectItemFieldValueGql(this.client, input);
  }

  async getPullRequest(
    owner: string,
    repo: string,
    prNumber: number,
  ): Promise<GitHubPullRequest | null> {
    const raw = await this.client.requestRest<{
      number: number;
      state: 'open' | 'closed';
      merged: boolean;
      merged_at: string | null;
      html_url: string;
    }>(
      'GET',
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNumber}`,
      undefined,
      true,
    );
    if (!raw) {
      return null;
    }
    return {
      number: raw.number,
      state: raw.state,
      merged: raw.merged,
      mergedAt: raw.merged_at,
      url: raw.html_url,
    };
  }
}
