import { createElement } from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useFollow from '../../src/hooks/useFollow';
import useScreen from '../../src/hooks/useScreen';

// jsdom does no layout: the sizes are set by hand, and the resize observer is
// called when the content grows.
const VIEW_HEIGHT = 500;
let contentHeight = 0;
let scrollTop = 0;
let onResize: () => void = () => {};

const Page = () => {
  const { scrollableContainer } = useFollow();
  return createElement('div', { ref: scrollableContainer });
};

const Screen = () => {
  const { screen, scrollTopAnchorRef, scrollBottomAnchorRef } = useScreen();
  return createElement(
    'div',
    { ref: screen, style: { overflowY: 'scroll' } },
    createElement('div', { ref: scrollTopAnchorRef }),
    createElement(Page),
    createElement('div', { ref: scrollBottomAnchorRef })
  );
};

const renderScreen = () => {
  const { container } = render(createElement(Screen));
  const screen = container.firstElementChild as HTMLDivElement;
  Object.defineProperties(screen, {
    clientHeight: { value: VIEW_HEIGHT },
    scrollHeight: { get: () => contentHeight },
    scrollTop: {
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = Math.min(value, contentHeight - VIEW_HEIGHT);
      },
    },
  });
  // The browser sends the scroll event later than the scroll itself
  const scrollEvent = () =>
    act(() => void screen.dispatchEvent(new Event('scroll')));
  return { scrollEvent };
};

const addLines = (height: number) => {
  contentHeight += height;
  act(() => onResize());
};

describe('useFollow', () => {
  beforeEach(() => {
    contentHeight = 1000;
    scrollTop = 500;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          onResize = callback;
        }
        observe() {}
        disconnect() {
          onResize = () => {};
        }
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps following when lines arrive before the scroll event', () => {
    const { scrollEvent } = renderScreen();
    scrollEvent();
    addLines(20);
    contentHeight += 20;
    scrollEvent();

    addLines(20);
    expect(scrollTop).toBe(contentHeight - VIEW_HEIGHT);
  });

  it('stops when the user scrolls up, and follows again from the bottom', () => {
    const { scrollEvent } = renderScreen();
    scrollEvent();
    addLines(20);
    scrollTop -= 30;
    scrollEvent();
    const position = scrollTop;
    addLines(20);
    expect(scrollTop).toBe(position);

    scrollTop = contentHeight - VIEW_HEIGHT;
    scrollEvent();
    addLines(20);
    expect(scrollTop).toBe(contentHeight - VIEW_HEIGHT);
  });
});
