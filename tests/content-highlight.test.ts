// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import {
  buildOutlineStyle,
  createElementOutline,
  resolveHighlightTarget,
  summarizeTarget,
} from '../lib/content-highlight';

describe('content highlight helpers', () => {
  it('ignores elements inside the extension root', () => {
    document.body.innerHTML = `
      <div id="trace-drop-overlay-root">
        <button id="inside">Inside</button>
      </div>
      <button id="outside">Outside</button>
    `;

    const inside = document.getElementById('inside');
    const outside = document.getElementById('outside');
    inside!.getBoundingClientRect = () =>
      ({
        top: 0,
        left: 0,
        width: 40,
        height: 20,
      }) as DOMRect;
    outside!.getBoundingClientRect = () =>
      ({
        top: 20,
        left: 20,
        width: 40,
        height: 20,
      }) as DOMRect;

    expect(resolveHighlightTarget('trace-drop-overlay-root', inside)).toBeNull();
    expect(resolveHighlightTarget('trace-drop-overlay-root', outside)).toBe(outside);
  });

  it('creates padded outlines and css styles', () => {
    const element = document.createElement('button');
    document.body.appendChild(element);
    element.getBoundingClientRect = () =>
      ({
        top: 50,
        left: 100,
        width: 80,
        height: 24,
      }) as DOMRect;

    const outline = createElementOutline(element, 'test-outline');
    const style = buildOutlineStyle(outline);

    expect(outline).toEqual({
      id: 'test-outline',
      top: 46,
      left: 96,
      width: 88,
      height: 32,
    });
    expect(style).toEqual({
      top: '46px',
      left: '96px',
      width: '88px',
      height: '32px',
    });
  });

  it('summarizes target metadata', () => {
    const element = document.createElement('button');
    element.setAttribute('aria-label', 'Save changes');
    element.setAttribute('role', 'button');
    element.textContent = '  Save   current  draft  ';

    expect(summarizeTarget(element)).toEqual({
      ariaLabel: 'Save changes',
      role: 'button',
      tagName: 'button',
      text: 'Save current draft',
    });
  });
});
