import {
  assertBacklogInitialized,
  createSystemActorContext,
  withSyncLockExclusive,
  type BacklogConfig,
  type BacklogService,
} from '@loomwork/core';
import { syncEpicIssues } from '../epics/index.ts';
import {
  buildExpectedProjectFieldSpecs,
  buildExpectedRepoLabels,
  formatPhaseName,
  resolveGitHubTarget,
  resolveGithubProjectTitle,
} from '../mapping/index.ts';
import { indexMilestonesByPhase } from '../pr/index.ts';
import type { GitHubPort } from '../port/index.ts';
import { runSingleSyncPass } from '../sync/sync-pass.ts';
import type { SyncInitResult, SyncOptions } from '../sync/sync-types.ts';
import { ensureProjectFields } from './project-fields.ts';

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
    const exactMatch = byLowerName.get(desired.name.toLowerCase());
    const legacyTipoMatch =
      !exactMatch && desired.name.startsWith('type:')
        ? byLowerName.get(`tipo:${desired.name.slice('type:'.length)}`.toLowerCase())
        : undefined;
    const current = exactMatch ?? legacyTipoMatch;

    if (!current) {
      if (!dryRun) {
        await github.createLabel(owner, repo, desired);
      }
      createdLabels.push(desired.name);
      continue;
    }

    const needsRename = current.name !== desired.name;
    const needsStyleUpdate =
      current.color.toLowerCase() !== desired.color.toLowerCase() ||
      current.description !== desired.description;
    if (needsRename || needsStyleUpdate) {
      if (!dryRun) {
        await github.updateLabel(owner, repo, desired, current.name);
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
    const title = formatPhaseName(phase, config.project.language);
    const phasePrefixRegex = new RegExp(`^(?:Fase|Phase)\\s+${phase.id}\\s+·`);
    const current = byTitle.get(title) ?? existing.find((m) => phasePrefixRegex.test(m.title));
    if (!current) {
      if (!dryRun) {
        await github.createMilestone(owner, repo, { title, description: phase.description });
      }
      createdMilestones.push(title);
      continue;
    }

    if (current.title !== title || (current.description ?? '') !== phase.description) {
      if (!dryRun) {
        await github.updateMilestone(owner, repo, current.number, {
          title,
          description: phase.description,
        });
      }
      updatedMilestones.push(title);
    }
  }

  return { createdMilestones, updatedMilestones };
}

/**
 * Idempotently initializes the Project v2, fields, labels, milestones, and epic parent issues
 * on GitHub and stores the resulting identifiers in `.loomwork/loomwork.yaml` and epic files.
 *
 * A real run holds `.sync.lock` from the first GitHub write to the last config write, waiting for
 * a running sync instead of coalescing. Syncs requested meanwhile get one pass before release.
 * `--dry-run` writes nothing, so it takes no lock.
 */
export async function runGithubSyncInit(
  service: BacklogService,
  github: GitHubPort,
  options: SyncOptions = {},
): Promise<SyncInitResult> {
  if (options.dryRun) {
    return performSyncInit(service, github, options);
  }

  const locations = await service.resolveLocations();
  assertBacklogInitialized(locations.backlogDir, locations.mainWorktreeDir);

  return withSyncLockExclusive(
    locations.backlogDir,
    async (lock) => {
      const result = await performSyncInit(service, github, options);
      if (await lock.takeSyncRequest()) {
        const config = await service.getConfig();
        await runSingleSyncPass(service, github, false, config, result.owner, result.repo);
      }
      return result;
    },
    options.initLockOptions,
  );
}

async function performSyncInit(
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

  const [details, epics, existingIssues] = await Promise.all([
    project ? github.getProjectDetails(project.id) : Promise.resolve(null),
    service.listEpicsFull(),
    github.listIssues(owner, repo),
  ]);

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

  const currentMilestones = await github.listMilestones(owner, repo);
  const milestoneByPhase = indexMilestonesByPhase(config, currentMilestones);
  await syncEpicIssues({
    service,
    github,
    owner,
    repo,
    epics,
    existingIssues,
    milestoneByPhase,
    dryRun,
  });

  const fieldSpecs = buildExpectedProjectFieldSpecs(config, epics);
  const { createdFields, updatedFields, fieldIds } = await ensureProjectFields({
    github,
    projectId: project?.id ?? null,
    existingFields: details?.fields ?? [],
    specs: fieldSpecs,
    config,
    dryRun,
  });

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
      .asActor(createSystemActorContext('Initialize GitHub Projects integration'))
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
