(() => {
  const key = 'eat-wishtoday.appearance.v1';
  const root = document.documentElement;
  let appearance = 'system';
  let accent = 'jade';
  let textSize = 'standard';
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (saved?.appearance === 'light' || saved?.appearance === 'dark') appearance = saved.appearance;
    if (['jade', 'ocean', 'iris', 'amber', 'rose', 'graphite'].includes(saved?.accent)) accent = saved.accent;
    if (['larger', 'largest'].includes(saved?.textSize)) textSize = saved.textSize;
  } catch {}
  const theme = appearance === 'dark' || (appearance === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  root.dataset.appearance = appearance;
  root.dataset.accent = accent;
  root.dataset.textSize = textSize;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  const canvas = root.style.getPropertyValue(`--canvas-${theme}`);
  root.style.backgroundColor = canvas;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', canvas);
})();
