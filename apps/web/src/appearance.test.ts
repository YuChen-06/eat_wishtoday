import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE, parseAppearancePreferences, resolveTheme } from './appearance.js';

describe('appearance preferences', () => {
  it('falls back independently for invalid stored values', () => {
    expect(parseAppearancePreferences('{"appearance":"sepia","accent":"ocean"}')).toEqual({ appearance: 'system', accent: 'ocean', textSize: 'standard' });
    expect(parseAppearancePreferences('{broken')).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearancePreferences('{"appearance":"dark","accent":["ocean"],"textSize":["largest"]}')).toEqual({ ...DEFAULT_APPEARANCE, appearance: 'dark' });
  });

  it('resolves system appearance from the current OS preference', () => {
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
  it('persists only the bounded text-size choices', () => {
    expect(parseAppearancePreferences('{"textSize":"largest"}').textSize).toBe('largest');
    expect(parseAppearancePreferences('{"textSize":"huge"}').textSize).toBe('standard');
  });
});
