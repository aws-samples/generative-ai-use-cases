import { describe, expect, it } from 'vitest';
import { cleanEncode } from '../../src/utils/URLUtils';

describe('cleanEncode', () => {
  it('encodes a URI that is not encoded yet', () => {
    expect(cleanEncode('https://example.com/docs/my file (1).pdf')).toBe(
      'https://example.com/docs/my%20file%20%281%29.pdf'
    );
  });

  it('leaves an already encoded URI as it is', () => {
    expect(cleanEncode('https://example.com/docs/my%20file.pdf')).toBe(
      'https://example.com/docs/my%20file.pdf'
    );
  });

  it('encodes a % that does not start an escape sequence', () => {
    expect(cleanEncode('https://example.com/docs/sales 100%.pdf')).toBe(
      'https://example.com/docs/sales%20100%25.pdf'
    );
  });

  it('encodes a % followed by text that is not hex', () => {
    expect(cleanEncode('https://example.com/docs/50%off.pdf')).toBe(
      'https://example.com/docs/50%25off.pdf'
    );
  });
});
