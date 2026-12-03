import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Textarea from '../../src/components/Textarea';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'ja' } }),
}));

// A browser with a microphone, so only the settings decide the button. The
// real useShowVoiceInput reads the user's setting from localStorage.
vi.mock('../../src/hooks/useVoiceInput', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/hooks/useVoiceInput')>();
  const voice = () => ({
    supported: true,
    status: 'idle',
    error: null,
    toggle: vi.fn(),
  });
  return { ...actual, default: voice, useVoiceInputInto: voice };
});

// The textarea resizes itself with ResizeObserver, which jsdom does not have
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const renderTextarea = (voiceInput?: boolean, label?: string) =>
  render(
    <Textarea
      value=""
      onChange={() => {}}
      voiceInput={voiceInput}
      label={label}
    />
  );

describe('Textarea voice input button', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows the microphone button on a field that asks for it', () => {
    renderTextarea(true);
    expect(screen.getByText('inputs.voice_input')).toBeTruthy();
  });

  it('hides it when the user turns it off on the Settings page', () => {
    localStorage.setItem('showVoiceInput', 'false');
    renderTextarea(true);
    expect(screen.queryByText('inputs.voice_input')).toBeNull();
  });

  it('puts the button inside the field it fills when there is no label', () => {
    const { container } = renderTextarea(true);
    const textarea = container.querySelector('textarea')!;
    const button = screen.getByRole('button');
    // The textarea and the button share one wrapper, with room for the button
    expect(textarea.parentElement).toBe(
      button.closest('.absolute')?.parentElement
    );
    expect(textarea.className).toContain('pr-9');
  });

  it('leaves a field without the button as it was', () => {
    localStorage.setItem('showVoiceInput', 'false');
    const { container } = renderTextarea(true);
    expect(container.querySelector('textarea')!.className).not.toContain(
      'pr-9'
    );
  });

  it('shows one button on a field with a label too', () => {
    renderTextarea(true, 'Prompt');
    expect(screen.getAllByText('inputs.voice_input')).toHaveLength(1);
  });

  it('does not show it on other fields', () => {
    renderTextarea();
    expect(screen.queryByText('inputs.voice_input')).toBeNull();
  });
});
