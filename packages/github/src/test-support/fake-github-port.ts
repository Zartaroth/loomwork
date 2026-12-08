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
import {
  applyProjectItemFieldUpdate,
  buildUpdatedProjectField,
  type StoredProject,
} from './fake-github-helpers.ts';

/**
 * In-memory `GitHubPort` double with write call counter for idempotency and `--dry-run` checks.
 */
export class FakeGitHubPort implements GitHubPort {
  readonly repoNodeIds = new Map<string, string>();
  readonly labels = new Map<string, GitHubLabel>();
  readonly milestones = new Map<number, GitHubMilestone>();
  readonly projects = new Map<string, StoredProject>();
  readonly issues = new Map<number, GitHubIssue>();
  readonly pullRequests = new Map<number, GitHubPullRequest>();
  readonly parentBySubIssueNodeId = new Map<string, string>();

  writeCallCount = 0;
  private nextMilestoneNumber = 1;
  private nextProjectNumber = 1;
  private nextIssueNumber = 1;
  private nextFieldSeq = 1;
  private nextOptionSeq = 1;
  private nextItemSeq = 1;

  constructor(owner = 'Zartaroth', repo = 'fivold-platform') {
    this.repoNodeIds.set(`${owner}/${repo}`, 'R_fake_repo_1');
  }

  resetWriteCount(): void {
    this.writeCallCount = 0;
  }

  async getRepositoryNodeId(owner: string, repo: string): Promise<string> {
    const key = `${owner}/${repo}`;
    const existing = this.repoNodeIds.get(key);
    if (existing) {
      return existing;
    }
    const created = `R_${owner}_${repo}`;
    this.repoNodeIds.set(key, created);
    return created;
  }

  async listLabels(_owner?: string, _repo?: string): Promise<GitHubLabel[]> {
    return [...this.labels.values()];
  }

  async createLabel(_owner: string, _repo: string, label: GitHubLabel): Promise<GitHubLabel> {
    this.writeCallCount += 1;
    const stored = { ...label, color: label.color.toLowerCase() };
    this.labels.set(label.name.toLowerCase(), stored);
    return stored;
  }

  async updateLabel(
    _owner: string,
    _repo: string,
    label: GitHubLabel,
    currentName = label.name,
  ): Promise<GitHubLabel> {
    this.writeCallCount += 1;
    if (currentName.toLowerCase() !== label.name.toLowerCase()) {
      this.labels.delete(currentName.toLowerCase());
    }
    const stored = { ...label, color: label.color.toLowerCase() };
    this.labels.set(label.name.toLowerCase(), stored);
    return stored;
  }

  async listMilestones(_owner?: string, _repo?: string): Promise<GitHubMilestone[]> {
    return [...this.milestones.values()];
  }

  async createMilestone(
    _owner: string,
    _repo: string,
    input: { title: string; description: string },
  ): Promise<GitHubMilestone> {
    this.writeCallCount += 1;
    const number = this.nextMilestoneNumber++;
    const milestone: GitHubMilestone = {
      number,
      title: input.title,
      description: input.description,
      state: 'open',
    };
    this.milestones.set(number, milestone);
    return milestone;
  }

  async updateMilestone(
    _owner: string,
    _repo: string,
    milestoneNumber: number,
    patch: { title?: string; description?: string; state?: 'open' | 'closed' },
  ): Promise<GitHubMilestone> {
    this.writeCallCount += 1;
    const current = this.milestones.get(milestoneNumber);
    if (!current) {
      throw new Error(`Missing milestone #${milestoneNumber}`);
    }
    const updated: GitHubMilestone = {
      ...current,
      ...patch,
    };
    this.milestones.set(milestoneNumber, updated);
    return updated;
  }

  async findUserProjectByTitle(
    _owner: string,
    title: string,
  ): Promise<GitHubProjectSummary | null> {
    for (const project of this.projects.values()) {
      if (project.title === title) {
        return {
          id: project.id,
          number: project.number,
          title: project.title,
          linkedRepoIds: [...project.linkedRepoIds],
        };
      }
    }
    return null;
  }

  async createUserProject(
    _owner: string,
    title: string,
    repositoryId: string,
  ): Promise<GitHubProjectSummary> {
    this.writeCallCount += 1;
    const number = this.nextProjectNumber++;
    const id = `PVT_fake_${number}`;
    const stored: StoredProject = {
      id,
      number,
      title,
      linkedRepoIds: new Set([repositoryId]),
      fields: [],
      items: [],
    };
    this.projects.set(id, stored);
    return {
      id,
      number,
      title,
      linkedRepoIds: [repositoryId],
    };
  }

  async linkProjectToRepository(projectId: string, repositoryId: string): Promise<void> {
    this.writeCallCount += 1;
    const project = this.projects.get(projectId);
    if (!project) {
      throw new Error(`Missing project ${projectId}`);
    }
    project.linkedRepoIds.add(repositoryId);
  }

  async getProjectDetails(projectId: string): Promise<GitHubProjectDetails> {
    const project = this.projects.get(projectId);
    if (!project) {
      throw new Error(`Missing project ${projectId}`);
    }
    return {
      id: project.id,
      number: project.number,
      title: project.title,
      fields: project.fields,
      items: project.items,
    };
  }

  async createProjectField(input: {
    projectId: string;
    name: string;
    dataType: 'SINGLE_SELECT' | 'TEXT';
    options?: readonly GitHubSingleSelectOptionInput[];
  }): Promise<GitHubProjectField> {
    this.writeCallCount += 1;
    const project = this.projects.get(input.projectId);
    if (!project) {
      throw new Error(`Missing project ${input.projectId}`);
    }
    const id = `PVTF_fake_${this.nextFieldSeq++}`;
    const field: GitHubProjectField =
      input.dataType === 'SINGLE_SELECT'
        ? {
            id,
            name: input.name,
            dataType: 'SINGLE_SELECT',
            options: (input.options ?? []).map((opt) => ({
              id: `PVTSSO_fake_${this.nextOptionSeq++}`,
              name: opt.name,
              color: opt.color,
              description: opt.description,
            })),
          }
        : {
            id,
            name: input.name,
            dataType: 'TEXT',
          };
    project.fields.push(field);
    return field;
  }

  async updateProjectField(input: {
    fieldId: string;
    name: string;
    options?: readonly GitHubSingleSelectOptionInput[];
  }): Promise<GitHubProjectField> {
    this.writeCallCount += 1;
    for (const project of this.projects.values()) {
      const idx = project.fields.findIndex((f) => f.id === input.fieldId);
      if (idx !== -1) {
        const current = project.fields[idx]!;
        const updated = buildUpdatedProjectField(
          current,
          input,
          () => `PVTSSO_fake_${this.nextOptionSeq++}`,
        );
        project.fields[idx] = updated;
        for (const item of project.items) {
          for (const fv of item.fieldValues) {
            if (fv.fieldId === updated.id) {
              fv.fieldName = updated.name;
            }
          }
        }
        return updated;
      }
    }
    throw new Error(`Missing field ${input.fieldId}`);
  }

  async listIssues(_owner?: string, _repo?: string): Promise<GitHubIssue[]> {
    return [...this.issues.values()];
  }

  async createIssue(
    _owner: string,
    _repo: string,
    input: GitHubIssueCreateInput,
  ): Promise<GitHubIssue> {
    this.writeCallCount += 1;
    const number = this.nextIssueNumber++;
    const issue: GitHubIssue = {
      number,
      nodeId: `I_fake_${number}`,
      title: input.title,
      body: input.body,
      state: 'open',
      stateReason: null,
      labels: [...input.labels],
      milestoneNumber: input.milestoneNumber,
    };
    this.issues.set(number, issue);
    return issue;
  }

  async updateIssue(
    _owner: string,
    _repo: string,
    issueNumber: number,
    patch: GitHubIssueUpdateInput,
  ): Promise<GitHubIssue> {
    this.writeCallCount += 1;
    const current = this.issues.get(issueNumber);
    if (!current) {
      throw new Error(`Missing issue #${issueNumber}`);
    }
    const updated: GitHubIssue = {
      ...current,
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.body !== undefined ? { body: patch.body } : {}),
      ...(patch.state !== undefined ? { state: patch.state } : {}),
      ...(patch.stateReason !== undefined ? { stateReason: patch.stateReason } : {}),
      ...(patch.labels !== undefined ? { labels: [...patch.labels] } : {}),
      ...(patch.milestoneNumber !== undefined ? { milestoneNumber: patch.milestoneNumber } : {}),
    };
    this.issues.set(issueNumber, updated);
    return updated;
  }

  async listSubIssues(
    _owner: string,
    _repo: string,
    parentIssueNumber: number,
  ): Promise<GitHubSubIssueRef[]> {
    const parent = this.issues.get(parentIssueNumber);
    if (!parent) {
      return [];
    }
    const result: GitHubSubIssueRef[] = [];
    for (const [childNodeId, parentNodeId] of this.parentBySubIssueNodeId.entries()) {
      if (parentNodeId !== parent.nodeId) continue;
      const childIssue = [...this.issues.values()].find((i) => i.nodeId === childNodeId);
      if (childIssue) {
        result.push({ number: childIssue.number, nodeId: childIssue.nodeId });
      }
    }
    return result.sort((a, b) => a.number - b.number);
  }

  async addSubIssue(
    _owner: string,
    _repo: string,
    parentIssueNodeId: string,
    subIssueNodeId: string,
    options: { replaceParent?: boolean } = {},
  ): Promise<void> {
    this.writeCallCount += 1;
    const existing = this.parentBySubIssueNodeId.get(subIssueNodeId);
    if (existing && existing !== parentIssueNodeId && !(options.replaceParent ?? true)) {
      throw new Error(`Issue ${subIssueNodeId} already has parent ${existing}`);
    }
    this.parentBySubIssueNodeId.set(subIssueNodeId, parentIssueNodeId);
  }

  async removeSubIssue(
    _owner: string,
    _repo: string,
    parentIssueNodeId: string,
    subIssueNodeId: string,
  ): Promise<void> {
    this.writeCallCount += 1;
    if (this.parentBySubIssueNodeId.get(subIssueNodeId) === parentIssueNodeId) {
      this.parentBySubIssueNodeId.delete(subIssueNodeId);
    }
  }

  async addIssueToProject(projectId: string, issueNodeId: string): Promise<string> {
    this.writeCallCount += 1;
    const project = this.projects.get(projectId);
    if (!project) {
      throw new Error(`Missing project ${projectId}`);
    }
    const issue = [...this.issues.values()].find((i) => i.nodeId === issueNodeId);
    const id = `PVTI_fake_${this.nextItemSeq++}`;
    project.items.push({
      id,
      issueNumber: issue?.number ?? null,
      issueNodeId,
      fieldValues: [],
    });
    return id;
  }

  async updateProjectItemFieldValue(input: {
    projectId: string;
    itemId: string;
    fieldId: string;
    value: { singleSelectOptionId: string } | { text: string };
  }): Promise<void> {
    this.writeCallCount += 1;
    const project = this.projects.get(input.projectId);
    if (!project) {
      throw new Error(`Missing project ${input.projectId}`);
    }
    applyProjectItemFieldUpdate(project, input.itemId, input.fieldId, input.value);
  }

  async getPullRequest(
    _owner: string,
    _repo: string,
    prNumber: number,
  ): Promise<GitHubPullRequest | null> {
    return this.pullRequests.get(prNumber) ?? null;
  }
}
