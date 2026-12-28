import { describe, it, expect } from 'vitest';
import { ShownMessage } from 'generative-ai-use-cases';
import {
  currentDateLine,
  currentTimeLine,
  withCurrentDate,
  withCurrentDateMode,
  sentTimeLinesFor,
} from '../../src/utils/currentDate';

const now = new Date(2026, 10, 7, 8, 30); // 2026-11-07 08:30 local, a Saturday

describe('currentDateLine', () => {
  it('uses the local calendar date, weekday and time zone', () => {
    expect(currentDateLine(now, 'Asia/Tokyo')).toBe(
      "Today's date is 2026-11-07 (Saturday, time zone: Asia/Tokyo)."
    );
  });

  it('leaves out the time zone when the browser does not report one', () => {
    expect(currentDateLine(now, '')).toBe(
      "Today's date is 2026-11-07 (Saturday)."
    );
  });

  it('does not include the time, so it changes only once a day', () => {
    const later = new Date(2026, 10, 7, 23, 59);
    expect(currentDateLine(later, 'UTC')).toBe(currentDateLine(now, 'UTC'));
  });
});

describe('currentTimeLine', () => {
  it('formats zero-padded local HH:mm with the available time zone', () => {
    const earlyMorning = new Date(2026, 10, 7, 8, 5);
    expect(currentTimeLine(earlyMorning, 'Asia/Tokyo')).toBe(
      'Current time: 08:05 (Asia/Tokyo).'
    );
    const midnight = new Date(2026, 10, 8, 0, 0);
    expect(currentTimeLine(midnight, 'UTC')).toBe('Current time: 00:00 (UTC).');
  });

  it('leaves out the time zone when the browser does not report one', () => {
    const earlyMorning = new Date(2026, 10, 7, 8, 5);
    expect(currentTimeLine(earlyMorning, '')).toBe('Current time: 08:05.');
    expect(currentTimeLine(earlyMorning, undefined)).toMatch(
      /^Current time: 08:05/
    );
  });
});

describe('withCurrentDate', () => {
  const messages: ShownMessage[] = [
    { role: 'system', content: 'You are a helpful assistant.' },
    { role: 'user', content: 'What day is it next Wednesday?' },
  ];

  it('appends the date to the system message only', () => {
    const result = withCurrentDate(messages, now);
    expect(result[0].content).toMatch(
      /^You are a helpful assistant\.\n\nToday's date is 2026-11-07 \(Saturday, /
    );
    expect(result[1]).toBe(messages[1]);
  });

  it('does not modify the stored messages', () => {
    withCurrentDate(messages, now);
    expect(messages[0].content).toBe('You are a helpful assistant.');
  });

  it('handles an empty system prompt', () => {
    const result = withCurrentDate(
      [{ role: 'system', content: '' }, messages[1]],
      now
    );
    expect(result[0].content).toMatch(/^Today's date is 2026-11-07/);
  });

  it('leaves messages without a leading system message unchanged', () => {
    const userOnly: ShownMessage[] = [messages[1]];
    expect(withCurrentDate(userOnly, now)).toEqual(userOnly);
  });
});

describe('withCurrentDateMode', () => {
  it('preserves user whitespace when appending the time', () => {
    const content = '    return value;  \n';
    const result = withCurrentDateMode(
      [{ role: 'user', content }],
      'datetime',
      now,
      'UTC'
    );
    expect(result[0].content).toBe(`${content}\n\nCurrent time: 08:30 (UTC).`);
  });

  const conversation: ShownMessage[] = [
    { role: 'system', content: 'You are a helpful assistant.' },
    { role: 'user', content: 'First question' },
    { role: 'assistant', content: 'First answer' },
    {
      role: 'user',
      content: 'Second question',
      extraData: [
        {
          type: 'image',
          name: 'photo.png',
          source: {
            type: 's3',
            mediaType: 'image/png',
            data: 's3://bucket/photo.png',
          },
        },
      ],
    },
  ];

  it('leaves every message unchanged in off mode', () => {
    const result = withCurrentDateMode(conversation, 'off', now, 'Asia/Tokyo');
    expect(result).toBe(conversation);
    expect(result[0]).toBe(conversation[0]);
    expect(result[3]).toBe(conversation[3]);
    expect(result[0].content).toBe('You are a helpful assistant.');
    expect(result[3].content).toBe('Second question');
  });

  it('matches withCurrentDate byte for byte in date mode, with and without time zone', () => {
    const withZone = withCurrentDateMode(
      conversation,
      'date',
      now,
      'Asia/Tokyo'
    );
    expect(withZone[0].content).toBe(
      "You are a helpful assistant.\n\nToday's date is 2026-11-07 (Saturday, time zone: Asia/Tokyo)."
    );
    expect(withZone[0].content).toBe(
      withCurrentDate(conversation, now, 'Asia/Tokyo')[0].content
    );
    expect(withZone[1]).toBe(conversation[1]);
    expect(withZone[2]).toBe(conversation[2]);
    expect(withZone[3]).toBe(conversation[3]);

    const withoutZone = withCurrentDateMode(conversation, 'date', now, '');
    expect(withoutZone[0].content).toBe(
      "You are a helpful assistant.\n\nToday's date is 2026-11-07 (Saturday)."
    );
    expect(withoutZone[0].content).toBe(
      withCurrentDate(conversation, now, '')[0].content
    );
  });

  it('appends local time exclusively to the latest user message in datetime mode', () => {
    const earlyMorning = new Date(2026, 10, 7, 8, 5);
    const result = withCurrentDateMode(
      conversation,
      'datetime',
      earlyMorning,
      'Asia/Tokyo'
    );

    expect(result[0].content).toBe(
      "You are a helpful assistant.\n\nToday's date is 2026-11-07 (Saturday, time zone: Asia/Tokyo)."
    );
    // Earlier turns are reused untouched
    expect(result[1]).toBe(conversation[1]);
    expect(result[2]).toBe(conversation[2]);
    // Latest user message gets zero-padded time and keeps attachments/metadata
    expect(result[3]).not.toBe(conversation[3]);
    expect(result[3].content).toBe(
      'Second question\n\nCurrent time: 08:05 (Asia/Tokyo).'
    );
    expect(result[3].extraData).toBe(conversation[3].extraData);
    // Original input is never mutated
    expect(conversation[0].content).toBe('You are a helpful assistant.');
    expect(conversation[3].content).toBe('Second question');
  });

  it('omits the time zone in datetime mode when the browser supplies none', () => {
    const earlyMorning = new Date(2026, 10, 7, 8, 5);
    const result = withCurrentDateMode(
      conversation,
      'datetime',
      earlyMorning,
      ''
    );

    expect(result[0].content).toBe(
      "You are a helpful assistant.\n\nToday's date is 2026-11-07 (Saturday)."
    );
    expect(result[3].content).toBe('Second question\n\nCurrent time: 08:05.');
  });

  it('keeps the system prompt identical across minutes on the same day while updating time', () => {
    const first = withCurrentDateMode(
      conversation,
      'datetime',
      new Date(2026, 10, 7, 8, 5),
      'Asia/Tokyo'
    );
    const second = withCurrentDateMode(
      conversation,
      'datetime',
      new Date(2026, 10, 7, 8, 42),
      'Asia/Tokyo'
    );

    expect(second[0].content).toBe(first[0].content);
    expect(first[3].content).toBe(
      'Second question\n\nCurrent time: 08:05 (Asia/Tokyo).'
    );
    expect(second[3].content).toBe(
      'Second question\n\nCurrent time: 08:42 (Asia/Tokyo).'
    );
  });

  it('updates both date and weekday when crossing midnight', () => {
    const beforeMidnight = withCurrentDateMode(
      conversation,
      'datetime',
      new Date(2026, 10, 7, 23, 59),
      'Asia/Tokyo'
    );
    const afterMidnight = withCurrentDateMode(
      conversation,
      'datetime',
      new Date(2026, 10, 8, 0, 1),
      'Asia/Tokyo'
    );

    expect(beforeMidnight[0].content).toBe(
      "You are a helpful assistant.\n\nToday's date is 2026-11-07 (Saturday, time zone: Asia/Tokyo)."
    );
    expect(beforeMidnight[3].content).toBe(
      'Second question\n\nCurrent time: 23:59 (Asia/Tokyo).'
    );
    expect(afterMidnight[0].content).toBe(
      "You are a helpful assistant.\n\nToday's date is 2026-11-08 (Sunday, time zone: Asia/Tokyo)."
    );
    expect(afterMidnight[3].content).toBe(
      'Second question\n\nCurrent time: 00:01 (Asia/Tokyo).'
    );
  });

  it('does not accumulate annotations when reprocessing the original conversation', () => {
    const first = withCurrentDateMode(
      conversation,
      'datetime',
      new Date(2026, 10, 7, 9, 0),
      'UTC'
    );
    const second = withCurrentDateMode(
      conversation,
      'datetime',
      new Date(2026, 10, 7, 9, 15),
      'UTC'
    );

    expect(first[0].content.match(/Today's date is/g)).toHaveLength(1);
    expect(second[0].content.match(/Today's date is/g)).toHaveLength(1);
    expect(first[3].content.match(/Current time:/g)).toHaveLength(1);
    expect(second[3].content.match(/Current time:/g)).toHaveLength(1);
  });

  it('omits the time annotation safely when no user message exists', () => {
    const systemOnly: ShownMessage[] = [
      { role: 'system', content: 'You are a helpful assistant.' },
      { role: 'assistant', content: 'Hello!' },
    ];
    const result = withCurrentDateMode(systemOnly, 'datetime', now, 'UTC');

    expect(result[0].content).toBe(
      "You are a helpful assistant.\n\nToday's date is 2026-11-07 (Saturday, time zone: UTC)."
    );
    expect(result[1]).toBe(systemOnly[1]);
    expect(withCurrentDateMode([], 'datetime', now, 'UTC')).toEqual([]);
  });
});

describe('withCurrentDateMode across the requests of one chat', () => {
  const at = (minute: number) => new Date(2026, 10, 7, 8, minute);
  const system: ShownMessage = { role: 'system', content: 'Be brief.' };
  const user = (content: string): ShownMessage => ({ role: 'user', content });
  const assistant = (content: string): ShownMessage => ({
    role: 'assistant',
    content,
  });
  const send = (
    messages: ShownMessage[],
    minute: number,
    lines: Map<number, string>,
    mode: 'off' | 'date' | 'datetime' = 'datetime'
  ) => withCurrentDateMode(messages, mode, at(minute), 'UTC', lines);

  it('sends earlier messages exactly as before, so the prompt cache matches', () => {
    const lines = new Map<number, string>();
    const first = [system, user('one')];
    const second = [...first, assistant('1'), user('two')];
    const third = [...second, assistant('2'), user('three')];

    const sentFirst = send(first, 1, lines);
    const sentSecond = send(second, 2, lines);
    const sentThird = send(third, 3, lines);

    expect(sentSecond.slice(0, sentFirst.length)).toEqual(sentFirst);
    expect(sentThird.slice(0, sentSecond.length)).toEqual(sentSecond);
    expect(sentThird[5].content).toBe('three\n\nCurrent time: 08:03 (UTC).');
    expect(third[1].content).toBe('one');
  });

  it('gives an edited or retried message the new time and keeps the earlier ones', () => {
    const lines = new Map<number, string>();
    send([system, user('one')], 1, lines);
    send([system, user('one'), assistant('1'), user('two')], 2, lines);
    const sent = send(
      [system, user('one'), assistant('1'), user('two, edited')],
      5,
      lines
    );
    expect(sent[1].content).toBe('one\n\nCurrent time: 08:01 (UTC).');
    expect(sent[3].content).toBe('two, edited\n\nCurrent time: 08:05 (UTC).');
  });

  it('does not carry times from a cleared chat into the next one', () => {
    const lines = new Map<number, string>();
    send([system, user('one')], 1, lines);
    send([system, user('one'), assistant('1'), user('two')], 2, lines);

    // Started over with the time switched off, then switched on again
    const restarted = [system, user('new')];
    send(restarted, 10, lines, 'date');
    const next = [...restarted, assistant('n'), user('new two')];
    send(next, 11, lines, 'off');
    const sent = send([...next, assistant('m'), user('last')], 12, lines);

    expect(sent.map((m) => m.content).slice(1)).toEqual([
      'new',
      'n',
      'new two',
      'm',
      'last\n\nCurrent time: 08:12 (UTC).',
    ]);
  });

  it('keeps the times of each chat apart', () => {
    expect(sentTimeLinesFor('/chat/a')).toBe(sentTimeLinesFor('/chat/a'));
    expect(sentTimeLinesFor('/chat/a')).not.toBe(sentTimeLinesFor('/chat/b'));
  });
});
