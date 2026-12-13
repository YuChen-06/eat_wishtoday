import { useEffect, useState } from 'react';
import { Check, Palette, SunMoon, Type } from 'lucide-react';
import { APPEARANCE_STORAGE_KEY, readAppearancePreferences, saveAppearancePreferences, type Accent, type Appearance, type AppearancePreferences, type TextSize } from '../../appearance';
import { SettingsSection } from './SettingsSection';
import { SettingsSelectRow } from './SettingsSelectRow';

const accents: { id: Accent; label: string }[] = [
  { id: 'jade', label: '青玉' },
  { id: 'ocean', label: '海蓝' },
  { id: 'iris', label: '鸢尾' },
  { id: 'amber', label: '暖砂' },
  { id: 'rose', label: '蔷薇' },
  { id: 'graphite', label: '石墨' },
];

export function AppearanceSettings() {
  const [preferences, setPreferences] = useState(readAppearancePreferences);
  const [error, setError] = useState('');
  function save(next: AppearancePreferences) {
    try { saveAppearancePreferences(next); setPreferences(next); setError(''); }
    catch { setError('无法保存外观偏好，请检查浏览器存储设置。'); }
  }
  useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === APPEARANCE_STORAGE_KEY) setPreferences(readAppearancePreferences()); };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const currentAccent = accents.find(accent => accent.id === preferences.accent)?.label ?? '';

  return <SettingsSection title="外观">
    {error && <p role="alert" className="error-banner settings-status">{error}</p>}
    <div className="settings-group">
      <SettingsSelectRow label="外观模式" icon={<SunMoon size={20}/>} value={preferences.appearance} onValueChange={value => save({ ...preferences, appearance: value as Appearance })} options={[
        { value: 'system', label: '跟随系统' }, { value: 'light', label: '浅色' }, { value: 'dark', label: '深色' },
      ]}/>
      <SettingsSelectRow label="文字大小" icon={<Type size={20}/>} value={preferences.textSize} onValueChange={value => save({ ...preferences, textSize: value as TextSize })} options={[
        { value: 'standard', label: '标准' }, { value: 'larger', label: '较大' }, { value: 'largest', label: '大字' },
      ]}/>
      <fieldset className="settings-accent-fieldset">
        <legend className="settings-accent-legend">
          <span className="settings-row-icon" aria-hidden="true"><Palette size={20}/></span>
          <span className="settings-row-label">强调色</span>
          <span className="settings-row-value">{currentAccent}</span>
        </legend>
        <div className="settings-accent-options">
          {accents.map(accent => <button key={accent.id} type="button" className="settings-accent" aria-pressed={preferences.accent === accent.id} onClick={() => save({ ...preferences, accent: accent.id })}>
            <span className="accent-swatch" data-accent={accent.id} aria-hidden="true">{preferences.accent === accent.id && <Check size={16}/>}</span>
            <span>{accent.label}</span>
          </button>)}
        </div>
      </fieldset>
    </div>
  </SettingsSection>;
}
