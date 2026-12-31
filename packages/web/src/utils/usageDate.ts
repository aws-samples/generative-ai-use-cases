/**
 * Lambda saves usage per UTC day (`YYYY-MM-DD`), so the usage pages count in
 * UTC days too, whatever the browser's time zone is.
 */

/**
 * The chart label (`MM/dd`) of a saved day. It is cut from the text:
 * `new Date('2026-12-26')` is midnight UTC, which is still December 25 in the
 * Americas.
 */
export const usageDateLabel = (date: string): string =>
  date.slice(5).replace('-', '/');

/** The first and last of the latest `days` UTC days, including today. */
export const usageDateRange = (
  days: number,
  now: Date = new Date()
): { startDate: string; endDate: string } => {
  const start = new Date(now);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: now.toISOString().slice(0, 10),
  };
};
