import type { BoardHostActions } from '../protocol/index.ts';
import { getPanelStrings } from '../i18n/index.ts';
import { resolveStateLanguage, type PanelAppState } from '../state/index.ts';
import { INIT_COMMAND } from '../views/no-loomwork-view.ts';

async function copyToClipboard(text: string, actions: BoardHostActions): Promise<void> {
  if (actions.copyText) {
    await actions.copyText(text);
    return;
  }
  await navigator.clipboard.writeText(text);
}

/**
 * Clicks of the screen for a project without Loomwork: copy the set-up command and open the large
 * view of another project's board. Returns true when the click was one of them.
 */
export function handleProjectClick(
  target: HTMLElement,
  state: PanelAppState,
  actions: BoardHostActions,
  render: () => void,
): boolean {
  const copyBtn = target.closest<HTMLElement>('#btn-copy-init');
  if (copyBtn) {
    const strings = getPanelStrings(resolveStateLanguage(state)).noLoomwork;
    void copyToClipboard(INIT_COMMAND, actions)
      .then(() => {
        copyBtn.textContent = strings.copied;
        setTimeout(() => {
          if (copyBtn.isConnected) {
            copyBtn.textContent = strings.copy;
          }
        }, 1500);
      })
      .catch(() => undefined);
    return true;
  }

  const openBtn = target.closest<HTMLElement>('[data-open-board-key]');
  if (openBtn?.dataset.openBoardKey && actions.openProjectBoard) {
    void Promise.resolve(actions.openProjectBoard(openBtn.dataset.openBoardKey))
      .then((res) => {
        if (res && typeof res === 'object' && 'ok' in res && !res.ok) {
          state.errorBanner =
            res.error ?? getPanelStrings(resolveStateLanguage(state)).errors.openBoardFailed;
          render();
        }
      })
      .catch((error) => {
        state.errorBanner = error instanceof Error ? error.message : String(error);
        render();
      });
    return true;
  }
  return false;
}
