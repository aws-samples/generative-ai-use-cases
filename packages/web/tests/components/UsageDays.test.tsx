import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { TokenUsageStats } from 'generative-ai-use-cases';

const { getUsage, getAdminUsage } = vi.hoisted(() => ({
  getUsage: vi.fn(),
  getAdminUsage: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
// jsdom has no layout, so write out the days a chart is given.
vi.mock('recharts', () => ({
  ResponsiveContainer: (props: { children: React.ReactNode }) => props.children,
  BarChart: (props: { data: { date: string }[] }) => (
    <div data-testid="days">{props.data.map((row) => row.date).join(' ')}</div>
  ),
  Bar: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}));
vi.mock('../../src/hooks/useModel', () => ({
  MODELS: { modelDisplayName: (id: string) => id },
}));
vi.mock('../../src/hooks/useIsAdmin', () => ({ default: () => true }));
vi.mock('../../src/hooks/useStatApi', () => ({
  default: () => ({ getTokenUsageByDateRange: getUsage }),
}));
vi.mock('../../src/hooks/useAdminApi', () => ({
  default: () => ({ getAdminTokenUsage: getAdminUsage }),
}));

import AdminPage from '../../src/pages/AdminPage';
import StatPage from '../../src/pages/StatPage';
import CostTimeSeriesChart from '../../src/components/charts/CostTimeSeriesChart';
import ModelExecutionsChart from '../../src/components/charts/ModelExecutionsChart';
import TokensTimeSeriesChart from '../../src/components/charts/TokensTimeSeriesChart';
import UsecaseDistributionChart from '../../src/components/charts/UsecaseDistributionChart';

const NEW_YORK = 'America/New_York';
const LOS_ANGELES = 'America/Los_Angeles';
const KOLKATA = 'Asia/Kolkata';
const TOKYO = 'Asia/Tokyo';

const usageOf = (date: string): TokenUsageStats => ({
  date,
  userId: 'u1',
  executions: { overall: 1, 'model#m': 1, 'usecase#/chat': 1 },
  inputTokens: { overall: 1 },
  outputTokens: { overall: 1 },
  cacheReadInputTokens: { overall: 0 },
  cacheWriteInputTokens: { overall: 0 },
  estimatedCostUsd: { overall: 1, 'model#m': 1 },
});

// `offset` (minutes behind UTC) fails the test if the zone is not set.
const setClock = (zone: string, offset: number, now: string) => {
  vi.stubEnv('TZ', zone);
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
  expect(new Date().getTimezoneOffset()).toBe(offset);
};

beforeEach(() => {
  const days = [usageOf('2026-12-31'), usageOf('2027-01-01')];
  getUsage.mockReset().mockResolvedValue(days);
  getAdminUsage.mockReset().mockResolvedValue({
    daily: days,
    users: [],
    models: [],
    estimatedCostUsd: 2,
    pricingDate: '2026-12-01',
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe.each([
  [NEW_YORK, 300],
  [LOS_ANGELES, 480],
  ['UTC', 0],
  [KOLKATA, -330],
  [TOKYO, -540],
])('chart labels in %s', (zone, offset) => {
  it.each([
    ['cost', CostTimeSeriesChart],
    ['tokens', TokensTimeSeriesChart],
    ['model executions', ModelExecutionsChart],
    ['use cases', UsecaseDistributionChart],
  ])('%s: the saved days', (_, Chart) => {
    setClock(zone, offset, '2027-01-01T12:00Z');
    render(
      <Chart
        data={[usageOf('2026-12-31'), usageOf('2027-01-01')]}
        title="title"
      />
    );
    expect(screen.getByTestId('days').textContent).toBe('12/31 01/01');
  });
});

describe.each([
  // Local time: December 26 20:00, December 31 17:00
  [NEW_YORK, 300, '2026-12-27T01:00Z', '2026-12-21', '2026-12-27'],
  [LOS_ANGELES, 480, '2027-01-01T01:00Z', '2026-12-26', '2027-01-01'],
  ['UTC', 0, '2026-12-27T12:00Z', '2026-12-21', '2026-12-27'],
  // Local time: December 27 05:00, 08:00 and 20:00
  [KOLKATA, -330, '2026-12-26T23:30Z', '2026-12-20', '2026-12-26'],
  [TOKYO, -540, '2026-12-26T23:00Z', '2026-12-20', '2026-12-26'],
  [TOKYO, -540, '2026-12-27T11:00Z', '2026-12-21', '2026-12-27'],
])('last 7 days in %s (%i) at %s', (zone, offset, now, start, end) => {
  it('usage page: ends on the current UTC day', async () => {
    setClock(zone, offset, now);
    render(<StatPage />);
    await waitFor(() => expect(screen.getAllByTestId('days')).toHaveLength(4));
    expect(getUsage.mock.calls).toEqual([[start, end]]);
  });

  it('admin page: ends on the current UTC day', async () => {
    setClock(zone, offset, now);
    render(<AdminPage />);
    await waitFor(() => expect(screen.getAllByTestId('days')).toHaveLength(3));
    expect(getAdminUsage.mock.calls).toEqual([[start, end, []]]);
  });
});
