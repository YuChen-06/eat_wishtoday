export type Appearance = 'system' | 'light' | 'dark';
export type Accent = 'jade' | 'ocean' | 'iris' | 'amber' | 'rose' | 'graphite';
export type TextSize = 'standard' | 'larger' | 'largest';
export type AppearancePreferences = { appearance: Appearance; accent: Accent; textSize: TextSize };

const APPEARANCE_KEY = 'eat-wishtoday.appearance.v1';
export const DEFAULT_APPEARANCE: AppearancePreferences = { appearance: 'system', accent: 'jade', textSize: 'standard' };

export function parseAppearancePreferences(value: string | null): AppearancePreferences {
  try {
    const parsed = JSON.parse(value ?? 'null') as Record<string, unknown> | null;
    return {
      appearance: parsed?.appearance === 'light' || parsed?.appearance === 'dark' ? parsed.appearance : 'system',
      accent: ['jade', 'ocean', 'iris', 'amber', 'rose', 'graphite'].some(accent => accent === parsed?.accent) ? parsed!.accent as Accent : 'jade',
      textSize: parsed?.textSize === 'larger' || parsed?.textSize === 'largest' ? parsed.textSize : 'standard',
    };
  } catch { return DEFAULT_APPEARANCE; }
}

export function resolveTheme(appearance: Appearance, prefersDark: boolean): 'light' | 'dark' {
  return appearance === 'system' ? prefersDark ? 'dark' : 'light' : appearance;
}

export function readAppearancePreferences(): AppearancePreferences {
  try { return parseAppearancePreferences(localStorage.getItem(APPEARANCE_KEY)); }
  catch { return DEFAULT_APPEARANCE; }
}

function applyAppearancePreferences(preferences: AppearancePreferences): void {
  const root = document.documentElement;
  const theme = resolveTheme(preferences.appearance, window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.appearance = preferences.appearance;
  root.dataset.accent = preferences.accent;
  root.dataset.textSize = preferences.textSize;
  root.dataset.theme = theme;
  root.style.removeProperty('color-scheme');
  root.style.removeProperty('background-color');
  const color = getComputedStyle(root).getPropertyValue('--color-bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
}

export function saveAppearancePreferences(preferences: AppearancePreferences): void {
  localStorage.setItem(APPEARANCE_KEY, JSON.stringify(preferences));
  applyAppearancePreferences(preferences);
}

export function initializeAppearance(): () => void {
  const applySaved = () => {
    const preferences = readAppearancePreferences();
    if (preferences.appearance === 'system') applyAppearancePreferences(preferences);
  };
  applyAppearancePreferences(readAppearancePreferences());
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', applySaved);
  return () => media.removeEventListener('change', applySaved);
}
