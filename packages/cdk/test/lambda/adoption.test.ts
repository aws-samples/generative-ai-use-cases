import { TokenUsageStats } from 'generative-ai-use-cases';
import { adoptionOf, datesBefore } from '../../lambda/utils/adoption';
import { datesInRange } from '../../lambda/utils/tokenUsage';

const used = (
  date: string,
  userId: string,
  usecases: string[] = ['chat'],
  executions = 1
): TokenUsageStats => ({
  date,
  userId,
  executions: {
    overall: executions,
    ...Object.fromEntries(usecases.map((u) => [`usecase#${u}`, executions])),
  },
  inputTokens: { overall: 0 },
  outputTokens: { overall: 0 },
  cacheReadInputTokens: { overall: 0 },
  cacheWriteInputTokens: { overall: 0 },
});

describe('datesBefore', () => {
  test('lists the 7 days before the start, across a month', () => {
    expect(datesBefore('2026-11-03')).toEqual([
      '2026-10-27',
      '2026-10-28',
      '2026-10-29',
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
    ]);
  });
});

describe('adoptionOf', () => {
  test('counts each user once over the period and per day', () => {
    const dates = datesInRange('2026-11-01', '2026-11-03');
    const result = adoptionOf({
      dates,
      records: [
        used('2026-11-01', 'alice'),
        used('2026-11-01', 'bob'),
        used('2026-11-02', 'alice'),
        used('2026-11-03', 'carol'),
      ],
      previousRecords: [],
      registeredUsers: 10,
    });
    expect(result.registeredUsers).toBe(10);
    expect(result.activeUsers).toBe(3);
    expect(result.granularity).toBe('day');
    expect(result.series).toEqual([
      {
        startDate: '2026-11-01',
        endDate: '2026-11-01',
        users: 2,
        returningUsers: 0,
      },
      {
        startDate: '2026-11-02',
        endDate: '2026-11-02',
        users: 1,
        returningUsers: 1,
      },
      {
        startDate: '2026-11-03',
        endDate: '2026-11-03',
        users: 1,
        returningUsers: 0,
      },
    ]);
  });

  test('uses the days before the range for the first period only as history', () => {
    const dates = datesInRange('2026-11-08', '2026-11-08');
    const result = adoptionOf({
      dates,
      records: [used('2026-11-08', 'alice'), used('2026-11-08', 'bob')],
      // alice 7 days before (counts), bob 8 days before is outside the window
      previousRecords: [used('2026-11-01', 'alice'), used('2026-10-31', 'bob')],
    });
    expect(result.activeUsers).toBe(2);
    expect(result.series[0].returningUsers).toBe(1);
    expect(result).not.toHaveProperty('registeredUsers');
  });

  test('ignores records without executions', () => {
    const result = adoptionOf({
      dates: ['2026-11-01'],
      records: [used('2026-11-01', 'alice', [], 0)],
      previousRecords: [],
    });
    expect(result.activeUsers).toBe(0);
    expect(result.usecases).toEqual([]);
  });

  test('groups more than 14 days into weeks counted back from the end', () => {
    // 16 days: a 2-day week, then two full weeks
    const dates = datesInRange('2026-11-01', '2026-11-16');
    const result = adoptionOf({
      dates,
      records: [
        used('2026-11-01', 'alice'),
        used('2026-11-05', 'alice'),
        used('2026-11-05', 'bob'),
        used('2026-11-12', 'bob'),
        used('2026-11-16', 'carol'),
      ],
      previousRecords: [],
    });
    expect(result.granularity).toBe('week');
    expect(result.series).toEqual([
      {
        startDate: '2026-11-01',
        endDate: '2026-11-02',
        users: 1,
        returningUsers: 0,
      },
      // alice was on 11-01, within the 7 days before 11-03
      {
        startDate: '2026-11-03',
        endDate: '2026-11-09',
        users: 2,
        returningUsers: 1,
      },
      // bob was on 11-05, within the 7 days before 11-10
      {
        startDate: '2026-11-10',
        endDate: '2026-11-16',
        users: 2,
        returningUsers: 1,
      },
    ]);
  });

  test('counts users per use case and in each half, most users first', () => {
    const dates = datesInRange('2026-11-01', '2026-11-04');
    const result = adoptionOf({
      dates,
      records: [
        used('2026-11-01', 'alice', ['chat']),
        used('2026-11-02', 'alice', ['chat', 'minutes']),
        used('2026-11-03', 'bob', ['minutes']),
        used('2026-11-04', 'carol', ['minutes', 'writer']),
      ],
      previousRecords: [],
    });
    expect(result.usecases).toEqual([
      { usecase: 'minutes', users: 3, firstHalfUsers: 1, secondHalfUsers: 2 },
      { usecase: 'chat', users: 1, firstHalfUsers: 1, secondHalfUsers: 0 },
      { usecase: 'writer', users: 1, firstHalfUsers: 0, secondHalfUsers: 1 },
    ]);
  });

  test('tells how many users of the week before the last 7 days came back', () => {
    const dates = datesInRange('2026-11-01', '2026-11-14');
    const result = adoptionOf({
      dates,
      records: [
        // The week before the last 7 days (11-01 to 11-07)
        used('2026-11-02', 'alice'),
        used('2026-11-03', 'bob'),
        used('2026-11-05', 'carol'),
        // The last 7 days (11-08 to 11-14)
        used('2026-11-09', 'alice'),
        used('2026-11-14', 'carol'),
        used('2026-11-10', 'dave'),
      ],
      previousRecords: [],
    });
    // alice and carol came back; bob did not; dave is new
    expect(result.retention).toEqual({ previousUsers: 3, retainedUsers: 2 });
  });

  test('compares the first 7 days with the 7 days before the range', () => {
    const dates = datesInRange('2026-11-08', '2026-11-14');
    const result = adoptionOf({
      dates,
      records: [used('2026-11-10', 'alice')],
      previousRecords: [used('2026-11-01', 'alice'), used('2026-11-07', 'bob')],
    });
    expect(result.retention).toEqual({ previousUsers: 2, retainedUsers: 1 });
  });
});
