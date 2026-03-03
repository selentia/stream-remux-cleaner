import { describe, expect, it } from 'vitest';
import { LOCALE_EN } from '../../src/renderer/i18n/en';
import { LOCALE_KO } from '../../src/renderer/i18n/ko';

describe('i18n locale packs', () => {
  it('keeps key sets aligned between Korean and English', () => {
    const enKeys = Object.keys(LOCALE_EN).sort();
    const koKeys = Object.keys(LOCALE_KO).sort();
    expect(koKeys).toEqual(enKeys);
  });

  it('contains non-empty messages for every key', () => {
    for (const key of Object.keys(LOCALE_EN) as Array<keyof typeof LOCALE_EN>) {
      expect(LOCALE_EN[key].trim().length).toBeGreaterThan(0);
      expect(LOCALE_KO[key].trim().length).toBeGreaterThan(0);
    }
  });
});
