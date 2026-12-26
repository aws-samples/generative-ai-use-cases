import { describe, expect, it } from 'vitest';
import { splitCodeIntoChunks } from '../../src/utils/splitCodeIntoChunks';

const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `line ${i}\n`).join('');

describe('splitCodeIntoChunks', () => {
  it('keeps short code in one chunk', () => {
    expect(splitCodeIntoChunks('')).toEqual([]);
    expect(splitCodeIntoChunks('a\n\nb')).toEqual(['a\n\nb']);
  });

  it('ends a chunk at a blank line when there is one', () => {
    const first = lines(50) + '\n';
    expect(splitCodeIntoChunks(first + lines(10))).toEqual([first, lines(10)]);
  });

  it('ends a chunk without a blank line too', () => {
    const chunks = splitCodeIntoChunks(lines(200));
    expect(chunks.length).toBe(3);
    expect(chunks.join('')).toBe(lines(200));
  });

  it('changes only the last chunk as code is added', () => {
    const code = (lines(30) + '\n').repeat(10) + lines(200);
    let previous: string[] = [];
    for (let end = 1; end <= code.length; end += 7) {
      const chunks = splitCodeIntoChunks(code.slice(0, end));
      expect(chunks.join('')).toBe(code.slice(0, end));
      const finished = previous.slice(0, -1);
      expect(chunks.slice(0, finished.length)).toEqual(finished);
      previous = chunks;
    }
  });
});
