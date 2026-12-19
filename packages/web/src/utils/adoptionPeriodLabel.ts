import { differenceInCalendarDays, format } from 'date-fns';
import { AdoptionPeriod } from 'generative-ai-use-cases';

const shortDate = (date: string) => format(new Date(date), 'MM/dd');

/**
 * The label of a period on the admin page's users chart: the date, or the
 * first and last dates. Weeks are counted back from the last day, so the first
 * one can be shorter (30 days are 4 weeks and 2 days); its fewer users would
 * read as a drop, so `withDays` labels it with its number of days.
 */
export const adoptionPeriodLabel = (
  period: Pick<AdoptionPeriod, 'startDate' | 'endDate'>,
  granularity: 'day' | 'week',
  withDays: (range: string, days: number) => string
): string => {
  const range =
    period.startDate === period.endDate
      ? shortDate(period.startDate)
      : `${shortDate(period.startDate)}–${shortDate(period.endDate)}`;
  const days =
    differenceInCalendarDays(
      new Date(period.endDate),
      new Date(period.startDate)
    ) + 1;
  return granularity === 'week' && days < 7 ? withDays(range, days) : range;
};
