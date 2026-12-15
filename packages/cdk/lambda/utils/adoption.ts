import {
  AdoptionPeriod,
  AdoptionRetention,
  AdoptionStats,
  TokenUsageStats,
  UsecaseAdoption,
} from 'generative-ai-use-cases';
import { datesInRange } from './tokenUsage';

const USECASE_PREFIX = 'usecase#';
/** Up to this many days, the series is per day; above it, per week. */
export const DAILY_SERIES_MAX_DAYS = 14;
/** A user is returning when they also had usage this many days before a period. */
export const RETURNING_WINDOW_DAYS = 7;

/** The `RETURNING_WINDOW_DAYS` days before `startDate` (YYYY-MM-DD), oldest first. */
export const datesBefore = (startDate: string): string[] => {
  const start = new Date(`${startDate}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - RETURNING_WINDOW_DAYS);
  return datesInRange(start.toISOString().slice(0, 10), startDate).slice(0, -1);
};

const used = (record: TokenUsageStats): boolean =>
  (record.executions?.overall ?? 0) > 0;

/** Users with usage on each date. */
const usersByDate = (records: TokenUsageStats[]): Map<string, Set<string>> => {
  const byDate = new Map<string, Set<string>>();
  for (const record of records) {
    if (!used(record)) continue;
    const users = byDate.get(record.date) ?? new Set<string>();
    users.add(record.userId);
    byDate.set(record.date, users);
  }
  return byDate;
};

const usersOn = (
  byDate: Map<string, Set<string>>,
  dates: string[]
): Set<string> => {
  const users = new Set<string>();
  for (const date of dates) {
    for (const user of byDate.get(date) ?? []) users.add(user);
  }
  return users;
};

/** Split `dates` into 7-day weeks counted back from the last date, oldest first. */
const weeksOf = (dates: string[]): string[][] => {
  const weeks: string[][] = [];
  for (let end = dates.length; end > 0; end -= 7) {
    weeks.unshift(dates.slice(Math.max(0, end - 7), end));
  }
  return weeks;
};

const usecaseUsers = (
  records: TokenUsageStats[],
  dates: Set<string>
): Map<string, Set<string>> => {
  const byUsecase = new Map<string, Set<string>>();
  for (const record of records) {
    if (!dates.has(record.date)) continue;
    for (const [key, value] of Object.entries(record.executions ?? {})) {
      if (!key.startsWith(USECASE_PREFIX) || !(Number(value) > 0)) continue;
      const usecase = key.slice(USECASE_PREFIX.length);
      const users = byUsecase.get(usecase) ?? new Set<string>();
      users.add(record.userId);
      byUsecase.set(usecase, users);
    }
  }
  return byUsecase;
};

/**
 * Counts of users over `dates` (oldest first). `previousRecords` are the
 * records of `datesBefore(dates[0])`, so that the first period can tell
 * returning users too.
 */
export const adoptionOf = (params: {
  dates: string[];
  records: TokenUsageStats[];
  previousRecords: TokenUsageStats[];
  registeredUsers?: number;
}): AdoptionStats => {
  const { dates, records, previousRecords } = params;
  const allDates = [...datesBefore(dates[0]), ...dates];
  const byDate = usersByDate([...previousRecords, ...records]);

  const granularity = dates.length <= DAILY_SERIES_MAX_DAYS ? 'day' : 'week';
  const periods =
    granularity === 'day' ? dates.map((d) => [d]) : weeksOf(dates);
  const series: AdoptionPeriod[] = periods.map((period) => {
    const start = allDates.indexOf(period[0]);
    const before = allDates.slice(
      Math.max(0, start - RETURNING_WINDOW_DAYS),
      start
    );
    const users = usersOn(byDate, period);
    const earlier = usersOn(byDate, before);
    return {
      startDate: period[0],
      endDate: period[period.length - 1],
      users: users.size,
      returningUsers: [...users].filter((user) => earlier.has(user)).length,
    };
  });

  // The users of the 7 days before the last 7 days, and how many of them came
  // back in the last 7 days (a period shorter than 7 days is compared whole).
  const lastWeek = dates.slice(-RETURNING_WINDOW_DAYS);
  const lastWeekStart = allDates.indexOf(lastWeek[0]);
  const previousUsers = usersOn(
    byDate,
    allDates.slice(
      Math.max(0, lastWeekStart - RETURNING_WINDOW_DAYS),
      lastWeekStart
    )
  );
  const lastWeekUsers = usersOn(byDate, lastWeek);
  const retention: AdoptionRetention = {
    previousUsers: previousUsers.size,
    retainedUsers: [...previousUsers].filter((user) => lastWeekUsers.has(user))
      .length,
  };

  const half = Math.floor(dates.length / 2);
  const all = usecaseUsers(records, new Set(dates));
  const first = usecaseUsers(records, new Set(dates.slice(0, half)));
  const second = usecaseUsers(records, new Set(dates.slice(half)));
  const usecases: UsecaseAdoption[] = [...all.entries()]
    .map(([usecase, users]) => ({
      usecase,
      users: users.size,
      firstHalfUsers: first.get(usecase)?.size ?? 0,
      secondHalfUsers: second.get(usecase)?.size ?? 0,
    }))
    .sort((a, b) => b.users - a.users || a.usecase.localeCompare(b.usecase));

  return {
    ...(params.registeredUsers !== undefined && {
      registeredUsers: params.registeredUsers,
    }),
    activeUsers: usersOn(byDate, dates).size,
    granularity,
    series,
    retention,
    usecases,
  };
};
