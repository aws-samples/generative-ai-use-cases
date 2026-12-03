import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { percent?: number }) =>
      options?.percent !== undefined ? `${key}:${options.percent}` : key,
  }),
}));

import ContextGauge from '../../src/components/ContextGauge';
import { contextUsage } from '../../src/utils/contextUsage';

const gauge = (inputTokens: number, onNewChat?: () => void) =>
  render(
    <ContextGauge
      usage={contextUsage(
        [
          {
            role: 'assistant',
            metadata: {
              usage: { inputTokens, outputTokens: 0, totalTokens: 0 },
            },
          },
        ],
        100_000
      )}
      onNewChat={onNewChat}
    />
  );

describe('ContextGauge (#1314)', () => {
  it('shows how much is left, without a warning while there is room', () => {
    gauge(30_000);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe(
      '70'
    );
    expect(screen.getByText('chat.context_gauge_label:70')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('warns and offers a new chat when little is left', () => {
    const onNewChat = vi.fn();
    gauge(85_000, onNewChat);
    expect(screen.getByRole('status').textContent).toContain(
      'chat.context_gauge_warning'
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'chat.context_gauge_new_chat' })
    );
    expect(onNewChat).toHaveBeenCalledOnce();
  });

  it('leaves the new chat button out when there is no handler', () => {
    gauge(85_000);
    expect(screen.getByRole('status').textContent).toContain(
      'chat.context_gauge_warning'
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says to start a new chat when almost nothing is left', () => {
    gauge(95_000);
    expect(screen.getByRole('status').textContent).toContain(
      'chat.context_gauge_critical'
    );
  });

  it('shows nothing when the limit or the usage is unknown', () => {
    const { container } = render(<ContextGauge usage={null} />);
    expect(container.innerHTML).toBe('');
  });
});
