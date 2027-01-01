import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import InputChatContent from '../../src/components/InputChatContent';
import { VoiceInputButton } from '../../src/components/VoiceInputButton';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'ja' } }),
}));

vi.mock('../../src/hooks/useChat', () => ({
  default: () => ({ loading: false, isEmpty: true }),
}));

vi.mock('../../src/hooks/useFiles', () => ({
  default: () => ({
    uploadedFiles: [],
    uploadFiles: vi.fn(),
    checkFiles: vi.fn(),
    deleteUploadedFile: vi.fn(),
    uploading: false,
    errorMessages: [],
  }),
}));

// A browser with a microphone, so only the settings decide the button
vi.mock('../../src/hooks/useVoiceInput', () => {
  const voice = () => ({
    supported: true,
    status: 'idle',
    error: null,
    toggle: vi.fn(),
  });
  return {
    voiceInputEnabled: true,
    default: voice,
    useVoiceInputInto: voice,
    useShowVoiceInput: () => localStorage.getItem('showVoiceInput') !== 'false',
  };
});

// The textarea resizes itself with ResizeObserver, which jsdom does not have
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const renderInput = (
  props: Partial<React.ComponentProps<typeof InputChatContent>> = {}
) =>
  render(
    <MemoryRouter>
      <InputChatContent
        content=""
        onChangeContent={() => {}}
        onSend={() => {}}
        voiceInput
        {...props}
        hideReset
      />
    </MemoryRouter>
  );

describe('InputChatContent voice input button', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows the microphone button by default', () => {
    renderInput();
    expect(
      screen.getByRole('button', { name: 'inputs.voice_input' })
    ).toBeTruthy();
  });

  it('names the stop action while recording', () => {
    render(
      <VoiceInputButton
        voice={{
          supported: true,
          status: 'recording',
          error: null,
          toggle: vi.fn(),
        }}
      />
    );
    expect(
      screen.getByRole('button', { name: 'inputs.voice_stop' })
    ).toBeTruthy();
  });

  it('hides it when the user turns it off on the Settings page', () => {
    localStorage.setItem('showVoiceInput', 'false');
    renderInput();
    expect(screen.queryByText('inputs.voice_input')).toBeNull();
  });

  it('does not show it on an input that does not ask for it', () => {
    renderInput({ voiceInput: false });
    expect(screen.queryByText('inputs.voice_input')).toBeNull();
  });
});

describe('InputChatContent button names', () => {
  it('names the toolbar actions and exposes the reasoning state', () => {
    renderInput({ reasoning: true, reasoningEnabled: true, setting: true });
    expect(
      screen.getByRole('button', { name: 'inputs.reasoning', pressed: true })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'inputs.setting' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'inputs.send' })).toBeTruthy();
  });

  it('keeps the visible effort as the settings button name', () => {
    renderInput({ setting: true, settingLabel: 'High' });
    expect(screen.getByRole('button', { name: 'High' })).toBeTruthy();
  });

  it.each([
    [false, 'common.loading'],
    [true, 'inputs.stop'],
  ] as const)('names the busy button when canStop is %s', (canStop, name) => {
    renderInput({ loading: true, canStop });
    expect(screen.getByRole('button', { name })).toBeTruthy();
  });

  it('uses the custom action name when updating a system prompt', () => {
    renderInput({ sendIcon: <svg />, sendAriaLabel: 'common.update' });
    expect(screen.getByRole('button', { name: 'common.update' })).toBeTruthy();
  });
});
