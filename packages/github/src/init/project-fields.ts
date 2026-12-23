import type { BacklogConfig } from '@loomwork/core';
import type { ProjectFieldKey, ProjectFieldSpec } from '../mapping/index.ts';
import type {
  GitHubPort,
  GitHubProjectField,
  GitHubSingleSelectOptionInput,
} from '../port/index.ts';

const LEGACY_FIELD_KEY_ALIASES: Readonly<Partial<Record<ProjectFieldKey, string>>> = {
  state: 'estado',
  phase: 'fase',
  role: 'agente',
  size: 'tamano',
  priority: 'prioridad',
};

export function mergeSingleSelectOptions(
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

function findExistingField(
  spec: ProjectFieldSpec,
  config: BacklogConfig,
  byId: ReadonlyMap<string, GitHubProjectField>,
  byName: ReadonlyMap<string, GitHubProjectField>,
): GitHubProjectField | undefined {
  const recordedId = config.github.fieldIds[spec.key];
  if (recordedId) {
    const foundById = byId.get(recordedId);
    if (foundById) return foundById;
  }
  const legacyKey = LEGACY_FIELD_KEY_ALIASES[spec.key];
  const legacyId = legacyKey ? config.github.fieldIds[legacyKey] : undefined;
  if (legacyId) {
    const foundByLegacyId = byId.get(legacyId);
    if (foundByLegacyId) return foundByLegacyId;
  }
  return byName.get(spec.name);
}

export async function ensureProjectFields(params: {
  github: GitHubPort;
  projectId: string | null;
  existingFields: readonly GitHubProjectField[];
  specs: readonly ProjectFieldSpec[];
  config: BacklogConfig;
  dryRun: boolean;
}): Promise<{
  createdFields: string[];
  updatedFields: string[];
  fieldIds: Record<string, string>;
}> {
  const { github, projectId, existingFields, specs, config, dryRun } = params;
  const byId = new Map(existingFields.map((f) => [f.id, f]));
  const byName = new Map(existingFields.map((f) => [f.name, f]));

  const createdFields: string[] = [];
  const updatedFields: string[] = [];
  const fieldIds: Record<string, string> = {};

  for (const spec of specs) {
    const existing = findExistingField(spec, config, byId, byName);
    if (!existing) {
      createdFields.push(spec.name);
      if (!dryRun && projectId) {
        const created = await github.createProjectField({
          projectId,
          name: spec.name,
          dataType: spec.dataType,
          options: spec.options,
        });
        fieldIds[spec.key] = created.id;
      }
      continue;
    }

    fieldIds[spec.key] = existing.id;
    const needsRename = existing.name !== spec.name;
    let optionsToWrite: readonly GitHubSingleSelectOptionInput[] | undefined;
    let hasOptionChanges = false;

    if (
      spec.dataType === 'SINGLE_SELECT' &&
      existing.dataType === 'SINGLE_SELECT' &&
      spec.options
    ) {
      const merged = mergeSingleSelectOptions(existing, spec.options);
      hasOptionChanges = merged.hasChanges;
      if (hasOptionChanges) {
        optionsToWrite = merged.merged;
      } else if (needsRename) {
        optionsToWrite = existing.options.map((opt) => ({
          id: opt.id,
          name: opt.name,
          color: opt.color,
          description: opt.description,
        }));
      }
    }

    if (needsRename || hasOptionChanges) {
      updatedFields.push(spec.name);
      if (!dryRun) {
        await github.updateProjectField({
          fieldId: existing.id,
          name: spec.name,
          ...(optionsToWrite !== undefined ? { options: optionsToWrite } : {}),
        });
      }
    }
  }

  return { createdFields, updatedFields, fieldIds };
}
