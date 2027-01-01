import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../src/hooks/useRagFile', () => ({
  default: () => ({ downloadDoc: vi.fn(), isS3Url: () => false }),
}));
vi.mock('../../src/hooks/useFileApi', () => ({
  default: () => ({ getFileDownloadSignedUrl: vi.fn() }),
}));

import Markdown from '../../src/components/Markdown';

const renderCode = (code: string, generating: boolean) => {
  const { container } = render(
    <MemoryRouter>
      <Markdown generating={generating}>
        {'```typescript\n' + code + '\n```'}
      </Markdown>
    </MemoryRouter>
  );
  return container.querySelector('pre pre, pre')!;
};

const functions = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `const f${i} = (a: number) => {\n  return a + ${i};\n};\n`
  ).join('\n');

describe('Markdown: a code block that is still being written', () => {
  it('looks the same as when it is complete', () => {
    const code = functions(3);
    expect(renderCode(code, true).innerHTML).toBe(
      renderCode(code, false).innerHTML
    );
  });

  it('keeps all of a long code block and its colors', () => {
    const code = functions(60);
    const streaming = renderCode(code, true);
    const complete = renderCode(code, false);
    expect(streaming.textContent).toBe(complete.textContent);

    const colors = (el: Element) =>
      Array.from(el.querySelectorAll('span.token')).map((span) => [
        span.textContent,
        span.getAttribute('style'),
      ]);
    expect(colors(streaming)).toEqual(colors(complete));
  });

  it('does not render the finished part again as the code grows', () => {
    const ui = (code: string) => (
      <MemoryRouter>
        <Markdown generating>{'```typescript\n' + code}</Markdown>
      </MemoryRouter>
    );
    const { container, rerender } = render(ui(functions(60)));
    const first = container.querySelector('span.token');
    rerender(ui(functions(80)));
    expect(first).not.toBeNull();
    expect(container.querySelector('span.token')).toBe(first);
  });
});
