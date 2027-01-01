import { describe, expect, it } from 'vitest';
import { adoptionPeriodLabel } from '../../src/utils/adoptionPeriodLabel';

const withDays = (range: string, days: number) => `${range} (${days} days)`;

describe('adoptionPeriodLabel', () => {
  it('labels a day with its date', () => {
    const day = { startDate: '2026-12-16', endDate: '2026-12-16' };
    expect(adoptionPeriodLabel(day, 'day', withDays)).toBe('12/16');
  });

  it('labels a full week with its first and last dates', () => {
    const week = { startDate: '2026-11-19', endDate: '2026-11-25' };
    expect(adoptionPeriodLabel(week, 'week', withDays)).toBe('11/19–11/25');
  });

  it('adds the number of days to a week shorter than 7 days', () => {
    // 30 days: the first week counted back from the last day has 2 days
    const first = { startDate: '2026-11-17', endDate: '2026-11-18' };
    expect(adoptionPeriodLabel(first, 'week', withDays)).toBe(
      '11/17–11/18 (2 days)'
    );
    // 90 days: 6 days, across a month
    const first90 = { startDate: '2026-09-18', endDate: '2026-09-23' };
    expect(adoptionPeriodLabel(first90, 'week', withDays)).toBe(
      '09/18–09/23 (6 days)'
    );
  });
});
