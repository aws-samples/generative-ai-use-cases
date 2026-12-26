import { afterEach, describe, expect, it, vi } from 'vitest';
import { usageDateLabel, usageDateRange } from '../../src/utils/usageDate';

const NEW_YORK = 'America/New_York';
const LOS_ANGELES = 'America/Los_Angeles';
const KOLKATA = 'Asia/Kolkata';
const TOKYO = 'Asia/Tokyo';

// `offset` (minutes behind UTC at `now`) fails the test if the zone is not set.
const setZone = (zone: string, now: Date, offset: number) => {
  vi.stubEnv('TZ', zone);
  expect(now.getTimezoneOffset()).toBe(offset);
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('usageDateLabel', () => {
  it.each([
    [NEW_YORK, 300],
    [LOS_ANGELES, 480],
    ['UTC', 0],
    [KOLKATA, -330],
    [TOKYO, -540],
  ])('shows the saved day in %s', (zone, offset) => {
    setZone(zone, new Date('2026-12-26T00:00Z'), offset);
    expect(usageDateLabel('2026-12-26')).toBe('12/26');
    expect(usageDateLabel('2027-01-01')).toBe('01/01');
  });
});

describe('usageDateRange', () => {
  it.each([
    // Around the start of a UTC day
    [NEW_YORK, 300, '2026-12-26T23:59Z', '2026-12-20', '2026-12-26'], // 18:59
    [NEW_YORK, 300, '2026-12-27T00:00Z', '2026-12-21', '2026-12-27'], // 19:00
    [KOLKATA, -330, '2026-12-26T23:59Z', '2026-12-20', '2026-12-26'], // 05:29
    [KOLKATA, -330, '2026-12-27T00:00Z', '2026-12-21', '2026-12-27'], // 05:30
    [TOKYO, -540, '2026-12-26T23:59Z', '2026-12-20', '2026-12-26'], // 08:59
    [TOKYO, -540, '2026-12-27T00:00Z', '2026-12-21', '2026-12-27'], // 09:00
    // The clocks change inside the period (March 8 and November 1)
    [NEW_YORK, 240, '2026-03-10T23:30Z', '2026-03-04', '2026-03-10'],
    [NEW_YORK, 300, '2026-11-03T00:30Z', '2026-10-28', '2026-11-03'],
    // Year end and leap day
    [LOS_ANGELES, 480, '2027-01-01T01:00Z', '2026-12-26', '2027-01-01'],
    ['UTC', 0, '2028-03-01T12:00Z', '2028-02-24', '2028-03-01'],
  ])('%s (%i) at %s: %s to %s', (zone, offset, time, startDate, endDate) => {
    const now = new Date(time);
    setZone(zone, now, offset);
    expect(usageDateRange(7, now)).toEqual({ startDate, endDate });
  });

  it('counts today as one of the days', () => {
    const now = new Date('2027-01-01T12:00Z');
    expect(usageDateRange(1, now).startDate).toBe('2027-01-01');
    expect(usageDateRange(30, now).startDate).toBe('2026-12-03');
    expect(usageDateRange(90, now).startDate).toBe('2026-10-04');
  });
});
