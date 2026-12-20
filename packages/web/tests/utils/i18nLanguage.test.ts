import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { i18n as I18n } from 'i18next';

let i18n: I18n;

// The browser's language, as navigator reports it
const setBrowserLanguage = (language: string) => {
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(language);
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue([language]);
};

// Choose the language again from the browser, as on a first visit
const detectLanguage = async () => {
  localStorage.clear();
  await i18n.changeLanguage();
  return i18n.resolvedLanguage;
};

describe('i18n language', () => {
  beforeAll(async () => {
    // As in index.html. The detector also reads it, after the browser's language
    document.documentElement.lang = 'en';
    // i18next counts a language as chosen only once it has some translations
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('hello: hello'))
    );
    ({ default: i18n } = await import('../../src/i18n/config'));
    if (!i18n.isInitialized) {
      await new Promise((resolve) => i18n.on('initialized', resolve));
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['ja-JP', 'ja'],
    ['ja', 'ja'],
    ['en-US', 'en'],
    ['ko-KR', 'ko'],
  ])('uses the translations of %s for %s', async (browser, resolved) => {
    setBrowserLanguage(browser);
    expect(await detectLanguage()).toBe(resolved);
  });

  it('falls back to English for a language the app does not have', async () => {
    setBrowserLanguage('fr-FR');
    expect(await detectLanguage()).toBe('en');
  });
});
