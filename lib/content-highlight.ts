import type { ScreenshotTarget } from './types';

export interface ElementOutline {
  id: string;
  top: number;
  left: number;
  width: number;
  height: number;
}

export function resolveHighlightTarget(
  rootId: string,
  target: EventTarget | null,
): Element | null {
  if (!(target instanceof Element)) {
    return null;
  }

  if (target.closest(`#${rootId}`)) {
    return null;
  }

  const element = target instanceof HTMLElement || target instanceof SVGElement
    ? target
    : target.parentElement;

  if (!element || element === document.documentElement || element === document.body) {
    return null;
  }

  const rect = element.getBoundingClientRect();
  if (rect.width < 6 || rect.height < 6) {
    return null;
  }

  return element;
}

export function createElementOutline(target: Element, id: string): ElementOutline {
  const rect = target.getBoundingClientRect();
  const padding = 4;

  return {
    id,
    top: Math.max(6, rect.top - padding),
    left: Math.max(6, rect.left - padding),
    width: Math.max(16, rect.width + padding * 2),
    height: Math.max(16, rect.height + padding * 2),
  };
}

export function buildOutlineStyle(outline: ElementOutline) {
  return {
    top: `${outline.top}px`,
    left: `${outline.left}px`,
    width: `${outline.width}px`,
    height: `${outline.height}px`,
  };
}

export function summarizeTarget(target: Element): ScreenshotTarget {
  const ariaLabel = target.getAttribute('aria-label') ?? undefined;
  const role = target.getAttribute('role') ?? undefined;
  const text = target.textContent?.trim().replace(/\s+/g, ' ').slice(0, 120) || undefined;

  return {
    ariaLabel,
    role,
    tagName: target.tagName.toLowerCase(),
    text,
  };
}
