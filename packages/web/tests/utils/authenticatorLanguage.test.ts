import { describe, expect, it } from 'vitest';
import { authenticatorLanguage } from '../../src/utils/authenticatorLanguage';

describe('authenticatorLanguage', () => {
  it.each(['ja', 'ko', 'zh', 'th', 'en'])(
    'shows the sign-in screen in %s, which Amplify UI has',
    (language) => {
      expect(authenticatorLanguage(language)).toBe(language);
    }
  );

  it('shows it in English for Vietnamese, which Amplify UI does not have', () => {
    expect(authenticatorLanguage('vi')).toBe('en');
  });

  it('shows it in English before the language is known', () => {
    expect(authenticatorLanguage(undefined)).toBe('en');
  });
});
