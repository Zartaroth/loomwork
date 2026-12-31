import path from 'node:path';
import type { ProjectInfo } from '@loomwork/board-ui';
import type { OrcaWorkerApi, WorkspaceContext, WorkspaceListItem } from '../../types/orca-api.ts';
import { canonicalKey, resolvePinnedPath, resolvePlace, type ResolvedPlace } from './candidate.ts';

const PLACE_TTL_MS = 10_000;

/** A project with an initialized backlog that the worker may read and write. */
export interface ProjectLocation {
  key: string;
  backlogDir: string;
  mainWorktreeDir: string;
  name: string;
  source: 'setting' | 'workspace';
}

/** What the user is looking at: a board, or a project without one (or no project at all). */
export type ActiveProject =
  | { kind: 'board'; location: ProjectLocation }
  | { kind: 'none'; project: ProjectInfo | null; errorMessage?: string };

interface CachedPlace {
  at: number;
  place: Promise<ResolvedPlace | null>;
}

function isLocal(ws: WorkspaceListItem): boolean {
  return ws.hostId === null || ws.hostId === 'local';
}

function nameOf(mainWorktreeDir: string, ws?: WorkspaceListItem): string {
  return ws?.project?.trim() || path.basename(mainWorktreeDir);
}

/**
 * Knows which projects exist in the host and which workspaces belong to each. The focused
 * workspace decides the active project; nothing falls back to "any other project that has one".
 */
export class ProjectRegistry {
  private readonly orca: OrcaWorkerApi;
  private readonly places = new Map<string, CachedPlace>();
  private workspaces: readonly WorkspaceListItem[] = [];
  private focus: WorkspaceContext | null = null;
  private activeKeyValue: string | null = null;

  constructor(orca: OrcaWorkerApi) {
    this.orca = orca;
  }

  update(focus: WorkspaceContext | null, workspaces: readonly WorkspaceListItem[]): void {
    this.focus = focus;
    this.workspaces = workspaces;
  }

  get activeKey(): string | null {
    return this.activeKeyValue;
  }

  get allWorkspaces(): readonly WorkspaceListItem[] {
    return this.workspaces;
  }

  private placeOf(folder: string): Promise<ResolvedPlace | null> {
    const cached = this.places.get(folder);
    if (cached && Date.now() - cached.at < PLACE_TTL_MS) {
      return cached.place;
    }
    const place = resolvePlace(folder);
    this.places.set(folder, { at: Date.now(), place });
    return place;
  }

  private async pinnedPath(): Promise<string> {
    try {
      const raw = await this.orca.settings.get('loomworkPath');
      return typeof raw === 'string' ? raw.trim() : '';
    } catch {
      return '';
    }
  }

  private toLocation(
    place: ResolvedPlace,
    source: ProjectLocation['source'],
    ws?: WorkspaceListItem,
  ): ProjectLocation | null {
    if (!place.backlogDir) {
      return null;
    }
    return {
      key: canonicalKey(place.backlogDir),
      backlogDir: place.backlogDir,
      mainWorktreeDir: place.mainWorktreeDir,
      name: nameOf(place.mainWorktreeDir, ws),
      source,
    };
  }

  /** The project of the sidebar: the pin when `loomworkPath` is set, else the focused workspace. */
  async resolveActive(): Promise<ActiveProject> {
    const pinned = await this.pinnedPath();
    if (pinned.length > 0) {
      const place = await resolvePinnedPath(pinned);
      const location = place ? this.toLocation(place, 'setting') : null;
      if (location) {
        this.activeKeyValue = location.key;
        return { kind: 'board', location };
      }
      this.activeKeyValue = null;
      return {
        kind: 'none',
        project: null,
        errorMessage: `No initialized backlog was found at the configured path: "${pinned}".`,
      };
    }

    const focusedId = this.focus?.workspaceId;
    const ws = focusedId ? this.workspaces.find((item) => item.id === focusedId) : undefined;
    if (!ws || !isLocal(ws)) {
      this.activeKeyValue = null;
      return { kind: 'none', project: null };
    }
    const place = await this.placeOf(ws.path);
    const location = place ? this.toLocation(place, 'workspace', ws) : null;
    if (location) {
      this.activeKeyValue = location.key;
      return { kind: 'board', location };
    }
    this.activeKeyValue = null;
    const folder = place?.mainWorktreeDir ?? ws.path;
    return {
      kind: 'none',
      project: { key: null, name: nameOf(folder, ws), path: folder },
    };
  }

  /** Every project open in the host that has a board, once each. */
  async listBoards(): Promise<ProjectLocation[]> {
    const found = new Map<string, ProjectLocation>();
    for (const ws of this.workspaces.filter(isLocal)) {
      const place = await this.placeOf(ws.path);
      const location = place ? this.toLocation(place, 'workspace', ws) : null;
      if (location && !found.has(location.key)) {
        found.set(location.key, location);
      }
    }
    return [...found.values()];
  }

  async otherBoards(exceptKey: string | null): Promise<ProjectInfo[]> {
    return (await this.listBoards())
      .filter((board) => board.key !== exceptKey)
      .map((board) => ({ key: board.key, name: board.name, path: board.mainWorktreeDir }));
  }

  /**
   * A key is known when it is the board of the pin or of an open workspace. Anything else (a
   * stale key, a project closed in the host, a made-up path) is not.
   */
  async lookup(key: string | null | undefined): Promise<ProjectLocation | null> {
    if (!key) {
      return null;
    }
    const pinned = await this.pinnedPath();
    if (pinned.length > 0) {
      const place = await resolvePinnedPath(pinned);
      const location = place ? this.toLocation(place, 'setting') : null;
      if (location?.key === key) {
        return location;
      }
    }
    return (await this.listBoards()).find((board) => board.key === key) ?? null;
  }

  /** The workspaces of one project: its main checkout and its linked worktrees. */
  async workspacesOf(location: ProjectLocation): Promise<WorkspaceListItem[]> {
    const members: WorkspaceListItem[] = [];
    for (const ws of this.workspaces.filter(isLocal)) {
      const place = await this.placeOf(ws.path);
      if (place && path.resolve(place.mainWorktreeDir) === path.resolve(location.mainWorktreeDir)) {
        members.push(ws);
      }
    }
    return members;
  }
}
