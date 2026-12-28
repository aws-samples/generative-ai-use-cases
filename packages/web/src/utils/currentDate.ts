import { ShownMessage } from 'generative-ai-use-cases';

export const CURRENT_DATE_MODES = ['off', 'date', 'datetime'] as const;
export type CurrentDateMode = (typeof CURRENT_DATE_MODES)[number];
export const DEFAULT_CURRENT_DATE_MODE: CurrentDateMode = 'date';

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const pad = (n: number) => String(n).padStart(2, '0');

const appendLine = (content: string, line: string): string =>
  [content, line].filter((s) => s !== '').join('\n\n');

/**
 * One line telling the model today's date in the user's own time zone.
 *
 * The browser builds it, not Lambda: Lambda runs in UTC, which is the previous
 * day for Japanese users until 09:00. Only the date is given (no time), so the
 * system prompt changes once a day and prompt caching keeps working.
 */
export const currentDateLine = (
  now: Date = new Date(),
  timeZone: string | undefined = Intl.DateTimeFormat().resolvedOptions()
    .timeZone
): string => {
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  // Older engines may not report a time zone; then it is left out.
  const zone = timeZone ? `, time zone: ${timeZone}` : '';
  return `Today's date is ${date} (${WEEKDAYS[now.getDay()]}${zone}).`;
};

/**
 * One line telling the model the browser's current local time.
 *
 * Appended to user messages in `datetime` mode, never to the system prompt, so
 * the system prompt stays stable across the day.
 */
export const currentTimeLine = (
  now: Date = new Date(),
  timeZone: string | undefined = Intl.DateTimeFormat().resolvedOptions()
    .timeZone
): string => {
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  // Older engines may not report a time zone; then it is left out.
  const zone = timeZone ? ` (${timeZone})` : '';
  return `Current time: ${time}${zone}.`;
};

/** The time line sent with each user message, by its index in the chat. */
export type SentTimeLines = Map<number, string>;

const sentTimeLinesByChat = new Map<string, SentTimeLines>();

/**
 * The time lines already sent in a chat. Kept outside the page component, like
 * the chat itself, so they survive moving to another page and back.
 */
export const sentTimeLinesFor = (chatKey: string): SentTimeLines => {
  let lines = sentTimeLinesByChat.get(chatKey);
  if (!lines) {
    lines = new Map();
    sentTimeLinesByChat.set(chatKey, lines);
  }
  return lines;
};

/**
 * Add today's date (and optionally local time) to a request according to mode.
 *
 * Used as `preProcessInput`, so it changes only what is sent to the model:
 * stored messages stay as the user wrote them, and a single `Date` is captured
 * per request so the date and time agree across midnight.
 *
 * Prompt caching needs the earlier messages to be sent exactly as before, so
 * `sentTimeLines` remembers the line each user message went out with and later
 * requests repeat it. This function updates it: the latest user message gets a
 * new line, and lines from there on (an edit, a retry or a new chat) are
 * dropped.
 */
export const withCurrentDateMode = (
  messages: ShownMessage[],
  mode: CurrentDateMode = DEFAULT_CURRENT_DATE_MODE,
  now: Date = new Date(),
  timeZone: string | undefined = Intl.DateTimeFormat().resolvedOptions()
    .timeZone,
  sentTimeLines: SentTimeLines = new Map()
): ShownMessage[] => {
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf('user');
  for (const index of [...sentTimeLines.keys()]) {
    if (index >= lastUserIndex) {
      sentTimeLines.delete(index);
    }
  }

  if (mode === 'off') {
    return messages;
  }

  const hasLeadingSystem = messages.length > 0 && messages[0].role === 'system';
  const addsTime = mode === 'datetime' && lastUserIndex !== -1;

  if (!hasLeadingSystem && !addsTime) {
    return messages;
  }

  const dateLine = hasLeadingSystem
    ? currentDateLine(now, timeZone)
    : undefined;
  if (addsTime) {
    sentTimeLines.set(lastUserIndex, currentTimeLine(now, timeZone));
  }

  return messages.map((message, i) => {
    if (i === 0 && dateLine !== undefined) {
      return {
        ...message,
        content: appendLine(message.content.trim(), dateLine),
      };
    }
    const timeLine =
      addsTime && message.role === 'user' ? sentTimeLines.get(i) : undefined;
    if (timeLine !== undefined) {
      return {
        ...message,
        content: appendLine(message.content, timeLine),
      };
    }
    return message;
  });
};

/**
 * Add today's date to the system message of a request.
 *
 * Used as `preProcessInput`, so it changes only what is sent to the model:
 * the system message stored with the chat stays as the user wrote it, and a
 * chat resumed on a later day gets that day's date.
 */
export const withCurrentDate = (
  messages: ShownMessage[],
  now: Date = new Date(),
  timeZone: string | undefined = Intl.DateTimeFormat().resolvedOptions()
    .timeZone
): ShownMessage[] => withCurrentDateMode(messages, 'date', now, timeZone);
