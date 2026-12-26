import React, { useState } from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MentionCandidate } from '../../../src/utils/mention';

// The textarea resizes itself with ResizeObserver, which jsdom lacks
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { name?: string }) =>
      opts?.name ? `${key}:${opts.name}` : key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('../../../src/hooks/useChat', () => ({
  default: () => ({ loading: false, isEmpty: true }),
}));
vi.mock('../../../src/hooks/useFiles', () => ({
  default: () => ({
    uploadedFiles: [],
    uploadFiles: vi.fn(),
    deleteUploadedFile: vi.fn(),
    uploading: false,
    errorMessages: [],
  }),
}));
vi.mock('../../../src/hooks/useUserSetting', () => ({
  default: () => ({ settingSubmitCmdOrCtrlEnter: false }),
}));

import InputChatContent from '../../../src/components/InputChatContent';

const candidates: MentionCandidate[] = [
  {
    id: '1',
    label: 'Expense Assistant',
    description: 'Checks receipts',
    tags: ['My agents'],
  },
  { id: '2', label: 'Travel Desk', tags: ['Public'] },
];

const Harness: React.FC<{
  onSelect: (c: MentionCandidate | null) => void;
  onSend: () => void;
}> = ({ onSelect, onSend }) => {
  const [content, setContent] = useState('');
  const [selected, setSelected] = useState<MentionCandidate | null>(null);
  return (
    <MemoryRouter>
      <InputChatContent
        content={content}
        onChangeContent={setContent}
        onSend={onSend}
        hideReset
        mention={{
          candidates,
          selected,
          onSelect: (c) => {
            setSelected(c);
            onSelect(c);
          },
        }}
      />
    </MemoryRouter>
  );
};

const setup = () => {
  const onSelect = vi.fn();
  const onSend = vi.fn();
  render(<Harness onSelect={onSelect} onSend={onSend} />);
  const textarea = screen.getByRole('textbox') as HTMLTextAreaElement;
  return { onSelect, onSend, textarea };
};

describe('InputChatContent mentions', () => {
  afterEach(() => cleanup());

  it('lists the candidates after "@" and narrows them by what follows', () => {
    const { textarea } = setup();
    fireEvent.change(textarea, { target: { value: 'ask @' } });
    expect(screen.getAllByRole('option')).toHaveLength(2);
    fireEvent.change(textarea, { target: { value: 'ask @trav' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Travel DeskPublic',
    ]);
  });

  it('chooses with the arrow keys and Enter, without sending', () => {
    const { textarea, onSelect, onSend } = setup();
    fireEvent.change(textarea, { target: { value: 'ask @' } });
    fireEvent.keyDown(textarea, { key: 'ArrowDown' });
    fireEvent.keyDown(textarea, { key: 'Enter' });

    expect(onSelect).toHaveBeenCalledWith(candidates[1]);
    expect(onSend).not.toHaveBeenCalled();
    expect(textarea.value).toBe('ask ');
    expect(screen.queryByRole('listbox')).toBeNull();
    // The chosen agent is shown above the input and can be cleared
    expect(screen.getByText('inputs.mention_to:Travel Desk')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('inputs.mention_clear'));
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('closes the list with Esc, and Enter then sends', () => {
    const { textarea, onSelect, onSend } = setup();
    fireEvent.change(textarea, { target: { value: '@' } });
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.change(textarea, { target: { value: 'hello' } });
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('does not react while an IME is composing', () => {
    const { textarea, onSelect } = setup();
    fireEvent.change(textarea, { target: { value: '@' } });
    fireEvent.keyDown(textarea, { key: 'Enter', isComposing: true });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('lists the candidates after a full-width at sign too', () => {
    const { textarea } = setup();
    fireEvent.change(textarea, { target: { value: '\uFF20trav' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
  });

  it('starts a mention from the @ button', () => {
    const { textarea } = setup();
    fireEvent.change(textarea, { target: { value: 'hello' } });
    fireEvent.click(screen.getByLabelText('inputs.mention'));
    expect(textarea.value).toBe('hello @');
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('chooses with the keys after the @ button', () => {
    const { textarea, onSelect } = setup();
    fireEvent.click(screen.getByLabelText('inputs.mention'));
    expect(document.activeElement).toBe(textarea);
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith(candidates[0]);
  });

  it('lists the candidates again after Esc, from the @ button', () => {
    const { textarea } = setup();
    fireEvent.change(textarea, { target: { value: 'ask @' } });
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(screen.getByLabelText('inputs.mention'));
    expect(textarea.value).toBe('ask @');
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('lists the candidates when the same text is typed again after Esc', () => {
    const { textarea } = setup();
    fireEvent.change(textarea, { target: { value: 'ask @' } });
    fireEvent.keyDown(textarea, { key: 'Escape' });
    fireEvent.change(textarea, { target: { value: 'ask ' } });
    fireEvent.change(textarea, { target: { value: 'ask @' } });
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('shows the model the chosen agent answers with', () => {
    render(
      <MemoryRouter>
        <InputChatContent
          content=""
          onChangeContent={vi.fn()}
          onSend={vi.fn()}
          hideReset
          mention={{
            candidates,
            selected: { label: 'Expense Assistant', model: 'Claude Haiku 4.5' },
            onSelect: vi.fn(),
          }}
        />
      </MemoryRouter>
    );
    expect(
      screen.getByText('inputs.mention_to:Expense Assistant')
    ).toBeTruthy();
    expect(screen.getByText('Claude Haiku 4.5')).toBeTruthy();
  });
});
