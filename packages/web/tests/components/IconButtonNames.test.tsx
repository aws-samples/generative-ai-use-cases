import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ButtonCopy from '../../src/components/ButtonCopy';
import ButtonFeedback from '../../src/components/ButtonFeedback';
import ChatMessage from '../../src/components/ChatMessage';
import ZoomUpImage from '../../src/components/ZoomUpImage';
import ButtonFavorite from '../../src/components/useCaseBuilder/ButtonFavorite';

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

afterEach(cleanup);

const pressed = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('icon buttons have names', () => {
  it('names the actions under an answer', () => {
    render(
      <MemoryRouter>
        <ChatMessage
          chatContent={{ role: 'assistant', content: 'Hi', feedback: 'good' }}
          allowRetry
        />
      </MemoryRouter>
    );
    expect(
      screen.getByRole('button', { name: 'chat.regenerate' })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'common.copy' })).toBeTruthy();
    expect(pressed('chat.good_answer')).toBe('true');
    expect(pressed('chat.bad_answer')).toBe('false');
  });

  it('names the edit button of a message of the user', () => {
    render(
      <MemoryRouter>
        <ChatMessage chatContent={{ role: 'user', content: 'Hi' }} editable />
      </MemoryRouter>
    );
    expect(
      screen.getByRole('button', { name: 'chat.edit_message' })
    ).toBeTruthy();
  });

  it('says whether a feedback or favorite is chosen', () => {
    render(
      <>
        <ButtonFeedback
          feedback="bad"
          message={{ role: 'assistant', content: '', feedback: 'bad' }}
          disabled={false}
          onClick={vi.fn()}
        />
        <ButtonFavorite isFavorite={false} onClick={vi.fn()} />
      </>
    );
    expect(pressed('chat.bad_answer')).toBe('true');
    expect(pressed('common.favorite')).toBe('false');
  });

  it('names the copy and remove buttons', () => {
    render(
      <MemoryRouter>
        <ButtonCopy text="x" />
        <ZoomUpImage src="data:," size="s" onDelete={vi.fn()} />
      </MemoryRouter>
    );
    expect(screen.getByRole('button', { name: 'common.copy' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'common.remove' })).toBeTruthy();
  });
});
