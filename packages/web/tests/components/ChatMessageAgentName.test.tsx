import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShownMessage } from 'generative-ai-use-cases';
import ChatMessage from '../../src/components/ChatMessage';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { resolvedLanguage: 'en' },
  }),
}));
vi.mock('../../src/hooks/useChat', () => ({
  default: () => ({ sendFeedback: vi.fn() }),
}));
vi.mock('../../src/hooks/useFiles', () => ({
  default: () => ({ getFileDownloadSignedUrl: vi.fn() }),
}));
vi.mock('../../src/hooks/useRagFile', () => ({
  default: () => ({ downloadDoc: vi.fn(), isS3Url: () => false }),
}));
vi.mock('../../src/hooks/useFileApi', () => ({
  default: () => ({ getFileDownloadSignedUrl: vi.fn() }),
}));
vi.mock('../../src/hooks/useUserSetting', () => ({
  default: () => ({ settingTypingAnimation: false }),
}));

const renderAnswer = (chatContent: ShownMessage) =>
  render(
    <MemoryRouter>
      <ChatMessage chatContent={chatContent} hideFeedback />
    </MemoryRouter>
  );

afterEach(cleanup);

describe('ChatMessage: the agent that answered', () => {
  it('shows the name of the Agent Builder agent beside the model', () => {
    renderAnswer({
      role: 'assistant',
      content: 'Up to 10,000 yen a night.',
      llmType: 'claude-sonnet',
      agentName: 'Expense Assistant',
    });
    expect(screen.getByTestId('answered-by').textContent).toBe(
      'Expense Assistant'
    );
  });

  it('shows no name for an answer of the chat model', () => {
    renderAnswer({ role: 'assistant', content: 'Hello', llmType: 'claude' });
    expect(screen.queryByTestId('answered-by')).toBeNull();
  });
});
