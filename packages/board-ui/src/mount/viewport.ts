import { resolveViewMode } from '../domain/index.ts';
import type { PanelAppState } from '../state/index.ts';

export function measureWidth(root: HTMLElement): number {
  const rectWidth = root.getBoundingClientRect().width;
  if (rectWidth > 0) {
    return Math.round(rectWidth);
  }
  if (typeof window !== 'undefined' && window.innerWidth > 0) {
    return window.innerWidth;
  }
  return 1024;
}

/** Follows the width of the root; calls `render` when the view mode (list or Kanban) changes. */
export function observeViewportWidth(
  root: HTMLElement,
  state: PanelAppState,
  mode: 'sidebar' | 'editor',
  render: () => void,
  onSameMode: () => void = () => {},
): () => void {
  if (mode === 'editor') {
    return () => {};
  }
  const handleResize = () => {
    const nextWidth = measureWidth(root);
    const prevMode = resolveViewMode(state.surface, state.viewportWidth);
    const nextMode = resolveViewMode(state.surface, nextWidth);
    state.viewportWidth = nextWidth;
    if (prevMode !== nextMode) {
      render();
    } else {
      onSameMode();
    }
  };

  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
  observer?.observe(root);
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', handleResize);
  }

  return () => {
    observer?.disconnect();
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', handleResize);
    }
  };
}
