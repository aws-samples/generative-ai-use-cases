import { describe, expect, it } from 'vitest';
import {
  filterMentionCandidates,
  MAX_MENTION_CANDIDATES,
  mentionQuery,
  normalizeForSearch,
  removeMentionQuery,
  searchMentionCandidates,
} from '../../src/utils/mention';

describe('mentionQuery', () => {
  it('finds a mention at the start or after a space', () => {
    expect(mentionQuery('@')).toBe('');
    expect(mentionQuery('@exp')).toBe('exp');
    expect(mentionQuery('please ask @exp')).toBe('exp');
    expect(mentionQuery('line one\n@exp')).toBe('exp');
  });

  it('accepts the full-width at sign typed with a Japanese input method', () => {
    expect(mentionQuery('\uFF20')).toBe('');
    expect(mentionQuery('\uFF20exp')).toBe('exp');
    // After an ideographic space
    expect(mentionQuery('hello\u3000\uFF20exp')).toBe('exp');
  });

  it('ignores an @ inside a word or a finished mention', () => {
    expect(mentionQuery('mail@example.com')).toBeNull();
    expect(mentionQuery('@exp and more')).toBeNull();
    expect(mentionQuery('no mention')).toBeNull();
  });
});

describe('removeMentionQuery', () => {
  it('removes only the mention being typed', () => {
    expect(removeMentionQuery('please ask @exp')).toBe('please ask ');
    expect(removeMentionQuery('@exp')).toBe('');
    expect(removeMentionQuery('please ask \uFF20exp')).toBe('please ask ');
  });
});

describe('filterMentionCandidates', () => {
  const candidates = [
    { id: '1', label: 'Expense Assistant' },
    { id: '2', label: 'Travel Desk' },
  ];

  it('matches any part of the label, ignoring case', () => {
    expect(filterMentionCandidates(candidates, 'assist')).toEqual([
      candidates[0],
    ]);
    expect(filterMentionCandidates(candidates, '')).toEqual(candidates);
  });

  it('shows a limited number at once', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      id: String(i),
      label: `Agent ${i}`,
    }));
    expect(filterMentionCandidates(many, 'agent')).toHaveLength(
      MAX_MENTION_CANDIDATES
    );
  });
});

// Japanese text is built from code points, since the lint rule keeps
// Japanese out of the source
const text = (...codePoints: number[]) => String.fromCodePoint(...codePoints);
const KEIHI_KATAKANA = text(0x30b1, 0x30a4, 0x30d2);
const KEIHI_HIRAGANA = text(0x3051, 0x3044, 0x3072);
const KEIHI_HALF_WIDTH = text(0xff79, 0xff72, 0xff8b);
// "expense check" (kanji and katakana) and "checks receipts"
const EXPENSE_CHECK = text(0x7d4c, 0x8cbb, 0x30c1, 0x30a7, 0x30c3, 0x30af);
const EXPENSE = text(0x7d4c, 0x8cbb);
const CHECK_HIRAGANA = text(0x3061, 0x3047, 0x3063, 0x304f);
const CHECKS_RECEIPTS = text(
  0x9818,
  0x53ce,
  0x66f8,
  0x3092,
  0x78ba,
  0x8a8d,
  0x3057,
  0x307e,
  0x3059
);
const RECEIPT = text(0x9818, 0x53ce, 0x66f8);

describe('normalizeForSearch', () => {
  it('folds width, case, and katakana to hiragana', () => {
    expect(normalizeForSearch(text(0xff21, 0xff22, 0xff23))).toBe('abc');
    expect(normalizeForSearch(KEIHI_HALF_WIDTH)).toBe(KEIHI_HIRAGANA);
    expect(normalizeForSearch(KEIHI_KATAKANA)).toBe(KEIHI_HIRAGANA);
  });
});

describe('searchMentionCandidates', () => {
  const candidates = [
    { id: '1', label: 'Expense Assistant', description: 'Checks receipts' },
    { id: '2', label: 'Travel Desk', description: 'Books trips' },
    { id: '3', label: EXPENSE_CHECK, description: CHECKS_RECEIPTS },
  ];

  it('searches the description too, without a limit', () => {
    expect(searchMentionCandidates(candidates, 'receipt')).toEqual([
      candidates[0],
    ]);
    const many = Array.from({ length: 20 }, (_, i) => ({
      id: String(i),
      label: `Agent ${i}`,
    }));
    expect(searchMentionCandidates(many, 'agent')).toHaveLength(20);
  });

  it('matches Japanese text, including hiragana for katakana', () => {
    expect(searchMentionCandidates(candidates, EXPENSE)).toEqual([
      candidates[2],
    ]);
    expect(searchMentionCandidates(candidates, CHECK_HIRAGANA)).toEqual([
      candidates[2],
    ]);
    // A word in the description
    expect(searchMentionCandidates(candidates, RECEIPT)).toEqual([
      candidates[2],
    ]);
  });
});
