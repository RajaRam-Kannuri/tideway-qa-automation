import type { BrowserContext } from '@playwright/test';

/**
 * Keeps payment data out of videos. Redaction can clean text artifacts after a run, but nothing can clean pixels, so
 * the fields and regions that may show card data are blurred on screen, in the page itself, from the first paint of
 * every page the context opens. Recordings, screenshots and anyone watching a headed run see only the blur; the DOM,
 * and so every locator and assertion, is unchanged.
 *
 * Elements are matched by accessible name, the same way the page objects find them: a form control by the text of its
 * <label> (or aria-label / aria-labelledby), a region by its aria-label / aria-labelledby. Matching is a
 * case-insensitive "contains", as Playwright's getByLabel matches.
 */
export interface RecordingMask {
  /** Labels of form controls whose value must never be visible (a card number, a security code). */
  readonly labels: readonly string[];
  /** Accessible names of whole regions that may show such data (a panel listing raw API requests). */
  readonly regions: readonly string[];
}

/** The CSS filter applied to masked elements. Strong enough that no digit of a card number is readable. */
export const RECORDING_BLUR = 'blur(14px)';

export async function blurInRecordings(context: BrowserContext, mask: RecordingMask): Promise<void> {
  await context.addInitScript(installMask, { names: [...mask.labels, ...mask.regions], blur: RECORDING_BLUR });
}

/** Runs inside the page, before its own scripts. Must be self-contained: Playwright serialises it. */
function installMask({ names, blur }: { names: string[]; blur: string }): void {
  const wanted = names.map(n => n.trim().toLowerCase());
  const text = (id: string) => document.getElementById(id)?.textContent ?? '';
  const nameOf = (el: Element): string => {
    const label = el.getAttribute('aria-label');
    if (label) return label;
    const ids = el.getAttribute('aria-labelledby');
    if (ids) return ids.split(/\s+/).map(text).join(' ');
    const labels = (el as HTMLInputElement).labels;
    return labels?.length ? Array.from(labels, l => l.textContent ?? '').join(' ') : '';
  };
  const apply = () => {
    for (const el of document.querySelectorAll<HTMLElement>('input, textarea, select, [aria-label], [aria-labelledby]')) {
      const name = nameOf(el).trim().toLowerCase();
      // Only write when needed: a write is itself a mutation, and the observer below would otherwise loop.
      if (name && wanted.some(w => name.includes(w)) && el.style.getPropertyValue('filter') !== blur) {
        el.style.setProperty('filter', blur, 'important');
      }
    }
  };
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      apply();
    });
  };
  const start = () => {
    apply();
    new MutationObserver(schedule).observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label', 'aria-labelledby', 'id', 'for'],
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}
