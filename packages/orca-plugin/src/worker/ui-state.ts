import type { PanelUiState, SelectTicketPayload, SelectTicketResponse } from '../protocol.ts';
import type { JsonValue, OrcaWorkerApi } from '../types/orca-api.ts';

const UI_STATE_STORAGE_KEY = 'panel-ui-state-v1';

export class WorkerUiStateCoordinator {
  private readonly orca: OrcaWorkerApi;
  private readonly pendingPanelProbes = new Map<string, (visible: boolean) => void>();

  constructor(orca: OrcaWorkerApi) {
    this.orca = orca;
  }

  async getUiState(): Promise<PanelUiState> {
    const raw = await this.orca.storage.get(UI_STATE_STORAGE_KEY);
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return raw as unknown as PanelUiState;
    }
    return {};
  }

  async setUiState(input: PanelUiState): Promise<PanelUiState> {
    const existing = await this.getUiState();
    const merged: PanelUiState = {
      ...existing,
      ...input,
      ...(existing.collapsedListGroups || input.collapsedListGroups
        ? {
            collapsedListGroups: {
              ...existing.collapsedListGroups,
              ...input.collapsedListGroups,
            },
          }
        : {}),
    };
    await this.orca.storage.set(UI_STATE_STORAGE_KEY, merged as unknown as JsonValue);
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
    await this.setUiState({
      selectedTicketId: input.ticketId,
      ...(input.ticketId ? { proposalsOpen: false } : {}),
    });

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
          ticketId: input.ticketId,
          fromSurface: input.fromSurface,
          probeId,
        });
      });
      return { ok: true, selectedTicketId: input.ticketId, panelVisible };
    }

    this.orca.panels.post('backlog.ticketSelected', {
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
