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

const renderMarkdown = (md: string) =>
  render(
    <MemoryRouter>
      <Markdown>{md}</Markdown>
    </MemoryRouter>
  ).container;

describe('Markdown strikethrough', () => {
  it('keeps two ranges written with a single ~ as text', () => {
    // remark-gfm's default would strike out "3 days, 5" here
    const container = renderMarkdown('It takes 1~3 days and costs 5~10 USD.');
    expect(container.querySelector('del')).toBeNull();
    expect(container.textContent).toContain(
      'It takes 1~3 days and costs 5~10 USD.'
    );
  });

  it('keeps a single ~ around a word as text', () => {
    const container = renderMarkdown('a ~b~ c');
    expect(container.querySelector('del')).toBeNull();
    expect(container.textContent).toContain('a ~b~ c');
  });

  it('still strikes out text between ~~', () => {
    const container = renderMarkdown('price ~~100~~ 80');
    const del = container.querySelector('del');
    expect(del?.textContent).toBe('100');
  });
});
