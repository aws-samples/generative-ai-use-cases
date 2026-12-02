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

describe('Markdown: an empty code block', () => {
  // The agent trace shows its latest piece while the answer is on its way,
  // and the piece that opens or closes a tool call is a fence alone
  it.each(['```', '```web_search', '```browser\n'])(
    'does not show "undefined" for %j',
    (md) => {
      expect(renderMarkdown(md).textContent).not.toContain('undefined');
    }
  );

  it('still shows the code of a code block', () => {
    expect(renderMarkdown('```\nabc\n```').textContent).toContain('abc');
  });
});
