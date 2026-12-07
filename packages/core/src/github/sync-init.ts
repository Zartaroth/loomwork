import { createSystemActorContext, type BacklogService } from '../core/service.ts';
import type { BacklogConfig } from '../domain/types.ts';
import {
  buildExpectedProjectFieldSpecs,
  buildExpectedRepoLabels,
  formatPhaseName,
  resolveGithubProjectTitle,
} from './mapping.ts';
import type { GitHubPort, GitHubProjectField, GitHubSingleSelectOptionInput } from './port.ts';
import { resolveGitHubTarget, type SyncInitResult, type SyncOptions } from './sync-types.ts';

async function ensureRepoLabels(
  github: GitHubPort,
  owner: string,
  repo: string,
  config: BacklogConfig,
  dryRun: boolean,
): Promise<{ createdLabels: string[]; updatedLabels: string[] }> {
  const existing = await github.listLabels(owner, repo);
  const byLowerName = new Map(existing.map((label) => [label.name.toLowerCase(), label]));
  const createdLabels: string[] = [];
  const updatedLabels: string[] = [];

  for (const desired of buildExpectedRepoLabels(config)) {
    const current = byLowerName.get(desired.name.toLowerCase());
    if (!current) {
      if (!dryRun) {
        await github.createLabel(owner, repo, desired);
      }
      createdLabels.push(desired.name);
      continue;
    }

    if (
      current.color.toLowerCase() !== desired.color.toLowerCase() ||
      current.description !== desired.description
    ) {
      if (!dryRun) {
        await github.updateLabel(owner, repo, desired);
      }
      updatedLabels.push(desired.name);
    }
  }

  return { createdLabels, updatedLabels };
}

async function ensureRepoMilestones(
  github: GitHubPort,
  owner: string,
  repo: string,
  config: BacklogConfig,
  dryRun: boolean,
): Promise<{ createdMilestones: string[]; updatedMilestones: string[] }> {
  const existing = await github.listMilestones(owner, repo);
  const byTitle = new Map(existing.map((m) => [m.title, m]));
  const createdMilestones: string[] = [];
  const updatedMilestones: string[] = [];

  for (const phase of config.phases) {
    const title = formatPhaseName(phase);
    const current = byTitle.get(title);
    if (!current) {
      if (!dryRun) {
        await github.createMilestone(owner, repo, { title, description: phase.description });
      }
      createdMilestones.push(title);
      continue;
    }

    if ((current.description ?? '') !== phase.description) {
      if (!dryRun) {
        await github.updateMilestone(owner, repo, current.number, {
          description: phase.description,
        });
      }
      updatedMilestones.push(title);
    }
  }

  return { createdMilestones, updatedMilestones };
}

function mergeSingleSelectOptions(
  existing: Extract<GitHubProjectField, { dataType: 'SINGLE_SELECT' }>,
  desired: readonly GitHubSingleSelectOptionInput[],
): { merged: GitHubSingleSelectOptionInput[]; hasChanges: boolean } {
  const existingNames = new Set(existing.options.map((o) => o.name));
  const missing = desired.filter((opt) => !existingNames.has(opt.name));
  if (missing.length === 0) {
    return { merged: [], hasChanges: false };
  }

  const merged: GitHubSingleSelectOptionInput[] = [
    ...existing.options.map((opt) => ({
      id: opt.id,
      name: opt.name,
      color: opt.color,
      description: opt.description,
    })),
    ...missing.map((opt) => ({
      name: opt.name,
      color: opt.color,
      description: opt.description,
    })),
  ];
  return { merged, hasChanges: true };
}

/**
 * Inicializa de forma idempotente el Project v2, campos, etiquetas y milestones en GitHub
 * y guarda los identificadores resultantes en `.backlog/backlog.yaml`.
 */
export async function runGithubSyncInit(
  service: BacklogService,
  github: GitHubPort,
  options: SyncOptions = {},
): Promise<SyncInitResult> {
  const dryRun = Boolean(options.dryRun);
  const config = await service.getConfig();
  const { owner, repo } = await resolveGitHubTarget(service, config, options.owner, options.repo);

  const projectTitle = resolveGithubProjectTitle(config);

  const repoNodeId = await github.getRepositoryNodeId(owner, repo);
  let project = config.github.projectId
    ? await github
        .getProjectDetails(config.github.projectId)
        .then((details) => ({
          id: details.id,
          number: details.number,
          title: details.title,
          linkedRepoIds: [repoNodeId] as readonly string[],
        }))
        .catch(() => null)
    : null;

  if (!project) {
    project = await github.findUserProjectByTitle(owner, projectTitle);
  }

  let createdProject = false;
  let linkedRepository = false;

  if (!project) {
    createdProject = true;
    linkedRepository = true;
    if (!dryRun) {
      project = await github.createUserProject(owner, projectTitle, repoNodeId);
    }
  } else if (!project.linkedRepoIds.includes(repoNodeId)) {
    linkedRepository = true;
    if (!dryRun) {
      await github.linkProjectToRepository(project.id, repoNodeId);
    }
  }

  const details = project ? await github.getProjectDetails(project.id) : null;
  const existingFieldsByName = new Map((details?.fields ?? []).map((f) => [f.name, f]));

  const createdFields: string[] = [];
  const updatedFields: string[] = [];
  const fieldIds: Record<string, string> = {};

  for (const spec of buildExpectedProjectFieldSpecs(config)) {
    const existing = existingFieldsByName.get(spec.name);
    if (!existing) {
      createdFields.push(spec.name);
      if (!dryRun && project) {
        const created = await github.createProjectField({
          projectId: project.id,
          name: spec.name,
          dataType: spec.dataType,
          options: spec.options,
        });
        fieldIds[spec.key] = created.id;
      }
      continue;
    }

    fieldIds[spec.key] = existing.id;
    if (
      spec.dataType === 'SINGLE_SELECT' &&
      existing.dataType === 'SINGLE_SELECT' &&
      spec.options
    ) {
      const { merged, hasChanges } = mergeSingleSelectOptions(existing, spec.options);
      if (hasChanges) {
        updatedFields.push(spec.name);
        if (!dryRun) {
          await github.updateProjectSingleSelectField({
            fieldId: existing.id,
            name: existing.name,
            options: merged,
          });
        }
      }
    }
  }

  const { createdLabels, updatedLabels } = await ensureRepoLabels(
    github,
    owner,
    repo,
    config,
    dryRun,
  );
  const { createdMilestones, updatedMilestones } = await ensureRepoMilestones(
    github,
    owner,
    repo,
    config,
    dryRun,
  );

  const nextGithubConfig: BacklogConfig['github'] = {
    ...config.github,
    owner,
    repo,
    projectNumber: project?.number ?? null,
    projectId: project?.id ?? null,
    fieldIds,
  };

  let configUpdated = JSON.stringify(config.github) !== JSON.stringify(nextGithubConfig);
  let commitSha: string | null = null;

  if (!dryRun) {
    const saved = await service
      .asActor(createSystemActorContext('Inicializar integración con GitHub Projects'))
      .saveGithubConfig(nextGithubConfig);
    configUpdated = saved.commitSha !== null;
    commitSha = saved.commitSha;
  }

  return {
    dryRun,
    owner,
    repo,
    projectTitle,
    projectNumber: project?.number ?? null,
    projectId: project?.id ?? null,
    createdProject,
    linkedRepository,
    createdFields,
    updatedFields,
    createdLabels,
    updatedLabels,
    createdMilestones,
    updatedMilestones,
    configUpdated,
    commitSha,
  };
}
