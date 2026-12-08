import { useState } from 'react';
import { Check } from 'lucide-react';
import { Link } from 'react-router';
import { readAppearancePreferences, saveAppearancePreferences, type Accent, type Appearance, type AppearancePreferences, type TextSize } from './appearance';
import { SelectField } from './ui/SelectField';

const accents: { id: Accent; label: string; swatch: string }[] = [
  { id: 'jade', label: '玉色', swatch: '#22614b' },
  { id: 'ocean', label: '海蓝', swatch: '#155e75' },
  { id: 'iris', label: '鸢尾', swatch: '#5b4b9a' },
  { id: 'amber', label: '琥珀', swatch: '#854d0e' },
  { id: 'rose', label: '蔷薇', swatch: '#9f1239' },
  { id: 'graphite', label: '石墨', swatch: '#444c55' },
];

export function AppearancePage() {
  const [preferences, setPreferences] = useState(readAppearancePreferences);
  const [error, setError] = useState('');
  function save(next: AppearancePreferences) {
    try { saveAppearancePreferences(next); setPreferences(next); setError(''); }
    catch { setError('无法保存外观偏好，请检查浏览器存储设置。'); }
  }
  function setMode(appearance: Appearance) { save({ ...preferences, appearance }); }
  function setAccent(accent: Accent) { save({ ...preferences, accent }); }
  function setTextSize(textSize: TextSize) { save({ ...preferences, textSize }); }

  return <section className="account-page appearance-page">
    <Link className="auth-back" to="/">返回首页</Link>
    <div className="page-heading"><h1>设置</h1></div>
    {error && <p role="alert" className="error-banner">{error}</p>}
    <article className="account-card appearance-card">
      <label className="field-label" htmlFor="appearance-mode">外观模式</label>
      <SelectField id="appearance-mode" label="外观模式" value={preferences.appearance} onValueChange={value => setMode(value as Appearance)} options={[
        { value: 'system', label: '跟随系统' }, { value: 'light', label: '浅色' }, { value: 'dark', label: '深色' },
      ]}/>
      <label className="field-label" htmlFor="text-size">文字大小</label>
      <SelectField id="text-size" label="文字大小" value={preferences.textSize} onValueChange={value => setTextSize(value as TextSize)} options={[
        { value: 'standard', label: '标准' }, { value: 'larger', label: '较大' }, { value: 'largest', label: '大字' },
      ]}/>
      <fieldset className="accent-fieldset"><legend>强调色</legend><div className="accent-options">
        {accents.map(accent => <button key={accent.id} type="button" className="accent-option" aria-pressed={preferences.accent === accent.id} onClick={() => setAccent(accent.id)}>
          <span className="accent-swatch" style={{ backgroundColor: accent.swatch }} aria-hidden="true">{preferences.accent === accent.id && <Check size={16}/>}</span><span>{accent.label}</span>
        </button>)}
      </div></fieldset>
    </article>
  </section>;
}
