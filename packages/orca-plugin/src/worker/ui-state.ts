import type { PanelUiState, SelectTicketPayload, SelectTicketResponse } from '@loomwork/board-ui';
import type { JsonValue, OrcaWorkerApi } from '../types/orca-api.ts';

const UI_STATE_STORAGE_KEY = 'panel-ui-state-v2';
/** Unscoped state of the old version: filters and groups were shared by every project. */
export const LEGACY_UI_STATE_STORAGE_KEY = 'panel-ui-state-v1';

function sanitizePersistedUiState(raw: unknown): PanelUiState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const cleaned: PanelUiState = {};
  if (typeof obj.discardedExpanded === 'boolean') {
    cleaned.discardedExpanded = obj.discardedExpanded;
  }
  if (
    obj.collapsedListGroups &&
    typeof obj.collapsedListGroups === 'object' &&
    !Array.isArray(obj.collapsedListGroups)
  ) {
    cleaned.collapsedListGroups = obj.collapsedListGroups as PanelUiState['collapsedListGroups'];
  }
  if (
    obj.kanbanColumnsExpanded &&
    typeof obj.kanbanColumnsExpanded === 'object' &&
    !Array.isArray(obj.kanbanColumnsExpanded)
  ) {
    cleaned.kanbanColumnsExpanded =
      obj.kanbanColumnsExpanded as PanelUiState['kanbanColumnsExpanded'];
  }
  if (obj.filters && typeof obj.filters === 'object' && !Array.isArray(obj.filters)) {
    cleaned.filters = obj.filters as PanelUiState['filters'];
  }
  if (
    obj.rejectedDragNotice === null ||
    (obj.rejectedDragNotice && typeof obj.rejectedDragNotice === 'object')
  ) {
    cleaned.rejectedDragNotice = obj.rejectedDragNotice as PanelUiState['rejectedDragNotice'];
  }
  return cleaned;
}

export class WorkerUiStateCoordinator {
  private readonly orca: OrcaWorkerApi;
  private readonly pendingPanelProbes = new Map<string, (visible: boolean) => void>();

  constructor(orca: OrcaWorkerApi) {
    this.orca = orca;
  }

  /** Drops the unscoped state of the old version; it belonged to no project and is not guessed. */
  async dropLegacyState(): Promise<void> {
    try {
      await this.orca.storage.delete(LEGACY_UI_STATE_STORAGE_KEY);
    } catch {
      // Nothing to drop
    }
  }

  private async readAll(): Promise<Record<string, unknown>> {
    const raw = await this.orca.storage.get(UI_STATE_STORAGE_KEY);
    return raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  }

  async getUiState(projectKey: string): Promise<PanelUiState> {
    return sanitizePersistedUiState((await this.readAll())[projectKey]);
  }

  async setUiState(projectKey: string, input: PanelUiState): Promise<PanelUiState> {
    const all = await this.readAll();
    const existing = sanitizePersistedUiState(all[projectKey]);
    const sanitizedInput = sanitizePersistedUiState(input);
    const merged: PanelUiState = {
      ...existing,
      ...sanitizedInput,
      ...(existing.kanbanColumnsExpanded || sanitizedInput.kanbanColumnsExpanded
        ? {
            kanbanColumnsExpanded: {
              ...existing.kanbanColumnsExpanded,
              ...sanitizedInput.kanbanColumnsExpanded,
            },
          }
        : {}),
      ...(existing.collapsedListGroups || sanitizedInput.collapsedListGroups
        ? {
            collapsedListGroups: {
              ...existing.collapsedListGroups,
              ...sanitizedInput.collapsedListGroups,
            },
          }
        : {}),
    };
    await this.orca.storage.set(UI_STATE_STORAGE_KEY, {
      ...all,
      [projectKey]: merged,
    } as unknown as JsonValue);
    return merged;
  }

  ackPanelProbe(probeId: string, visible: boolean): void {
    const resolve = this.pendingPanelProbes.get(probeId);
    if (resolve) {
      this.pendingPanelProbes.delete(probeId);
      resolve(Boolean(visible));
    }
  }

  async selectTicket(input: SelectTicketPayload): Promise<SelectTicketResponse> {
    if (input.fromSurface === 'editor' && input.ticketId !== null) {
      const probeId = `probe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const panelVisible = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          this.pendingPanelProbes.delete(probeId);
          resolve(false);
        }, 220);
        this.pendingPanelProbes.set(probeId, (visible) => {
          clearTimeout(timer);
          resolve(visible);
        });
        this.orca.panels.post('backlog.ticketSelected', {
          projectKey: input.projectKey ?? null,
          ticketId: input.ticketId,
          fromSurface: input.fromSurface,
          probeId,
        });
      });
      return { ok: true, selectedTicketId: input.ticketId, panelVisible };
    }

    this.orca.panels.post('backlog.ticketSelected', {
      projectKey: input.projectKey ?? null,
      ticketId: input.ticketId,
      fromSurface: input.fromSurface,
    });
    return {
      ok: true,
      selectedTicketId: input.ticketId,
      panelVisible: input.fromSurface === 'panel',
    };
  }

  dispose(): void {
    for (const resolve of this.pendingPanelProbes.values()) {
      resolve(false);
    }
    this.pendingPanelProbes.clear();
  }
}
