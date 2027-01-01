import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AdoptionStats } from 'generative-ai-use-cases';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      options ? [key, ...Object.values(options)].join(':') : key,
  }),
}));

// recharts needs a measured container; the chart's data is checked through
// the section's own text instead.
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div style={{ width: 600, height: 300 }}>{children}</div>
    ),
  };
});

import AdoptionSection from '../../src/components/admin/AdoptionSection';

const adoption = (overrides: Partial<AdoptionStats> = {}): AdoptionStats => ({
  registeredUsers: 300,
  activeUsers: 126,
  granularity: 'week',
  series: [
    {
      startDate: '2026-11-01',
      endDate: '2026-11-07',
      users: 80,
      returningUsers: 50,
    },
  ],
  retention: { previousUsers: 80, retainedUsers: 60 },
  usecases: [
    { usecase: 'chat', users: 98, firstHalfUsers: 81, secondHalfUsers: 95 },
    { usecase: 'writer', users: 20, firstHalfUsers: 18, secondHalfUsers: 15 },
    { usecase: 'rag', users: 5, firstHalfUsers: 3, secondHalfUsers: 3 },
  ],
  ...overrides,
});

describe('AdoptionSection (#1951)', () => {
  it('shows the adoption rate with the active and the registered users', () => {
    render(<AdoptionSection adoption={adoption()} />);
    // 126 / 300 = 42%
    expect(screen.getByText('42%')).toBeTruthy();
    expect(screen.getByText('admin.adoption_rate_note:126:300')).toBeTruthy();
    expect(screen.getByText('admin.users_per_week')).toBeTruthy();
  });

  it('shows a dash when the registered users could not be read', () => {
    render(
      <AdoptionSection adoption={adoption({ registeredUsers: undefined })} />
    );
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.getByText('admin.adoption_rate_note:126:—')).toBeTruthy();
  });

  it('titles the chart per day for short periods', () => {
    render(<AdoptionSection adoption={adoption({ granularity: 'day' })} />);
    expect(screen.getByText('admin.users_per_day')).toBeTruthy();
  });

  it('lists users per use case with the change between the halves', () => {
    render(<AdoptionSection adoption={adoption()} />);
    expect(screen.getByText('admin.half_change:81:95')).toBeTruthy();
    expect(screen.getByLabelText('admin.increased')).toBeTruthy();
    expect(screen.getByText('admin.half_change:18:15')).toBeTruthy();
    expect(screen.getByLabelText('admin.decreased')).toBeTruthy();
    // No arrow when the halves are the same
    expect(screen.getAllByLabelText(/admin\.(in|de)creased/)).toHaveLength(2);
  });

  it('says there is no data without use cases', () => {
    render(<AdoptionSection adoption={adoption({ usecases: [] })} />);
    expect(screen.getByText('stat.no_data_available')).toBeTruthy();
  });

  it('shows the retention of the last 7 days', () => {
    render(<AdoptionSection adoption={adoption()} />);
    // 60 / 80 = 75%
    expect(screen.getByText('75%')).toBeTruthy();
    expect(screen.getByText('admin.retention_rate_note:60:80')).toBeTruthy();
  });

  it('shows a dash for the retention when nobody used it before', () => {
    render(
      <AdoptionSection
        adoption={adoption({
          retention: { previousUsers: 0, retainedUsers: 0 },
        })}
      />
    );
    expect(screen.getByText('admin.retention_rate_note:0:0')).toBeTruthy();
    expect(screen.getAllByText('—')).toHaveLength(1);
  });
});
