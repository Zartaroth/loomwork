/**
 * Updates `.can-scroll-left` and `.can-scroll-right` classes on `.phase-tabs-wrap`
 * to drive horizontal overflow edge fades.
 */
export function updatePhaseTabsFade(tabsEl: HTMLElement): void {
  const wrap = tabsEl.closest<HTMLElement>('.phase-tabs-wrap');
  if (!wrap) {
    return;
  }
  const maxScroll = Math.max(0, tabsEl.scrollWidth - tabsEl.clientWidth);
  wrap.classList.toggle('can-scroll-left', tabsEl.scrollLeft > 1);
  wrap.classList.toggle('can-scroll-right', maxScroll > 1 && tabsEl.scrollLeft < maxScroll - 1);
}

/**
 * Restores `.phase-tabs` scroll position, optionally scrolls the active tab into view,
 * binds its passive scroll listener, and updates edge-fade classes.
 */
export function syncPhaseTabsScroll(
  root: HTMLElement,
  previousScrollLeft: number,
  scrollActiveIntoView: boolean,
): void {
  const tabsEl = root.querySelector<HTMLElement>('.phase-tabs');
  if (!tabsEl) {
    return;
  }

  tabsEl.scrollLeft = previousScrollLeft;

  if (scrollActiveIntoView) {
    const activeTab = tabsEl.querySelector<HTMLElement>('.phase-tab.is-active');
    if (activeTab) {
      const tabLeft = activeTab.offsetLeft;
      const tabRight = tabLeft + activeTab.offsetWidth;
      const viewLeft = tabsEl.scrollLeft;
      const viewRight = viewLeft + tabsEl.clientWidth;
      if (tabLeft < viewLeft) {
        tabsEl.scrollLeft = Math.max(0, tabLeft - 12);
      } else if (tabRight > viewRight) {
        tabsEl.scrollLeft = Math.max(0, tabRight - tabsEl.clientWidth + 12);
      }
    }
  }

  tabsEl.addEventListener(
    'scroll',
    () => {
      updatePhaseTabsFade(tabsEl);
    },
    { passive: true },
  );

  updatePhaseTabsFade(tabsEl);
}
