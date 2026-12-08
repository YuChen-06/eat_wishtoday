(() => {
  const key = 'eat-wishtoday.appearance.v1';
  const root = document.documentElement;
  let appearance = 'system';
  let accent = 'jade';
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (saved?.appearance === 'light' || saved?.appearance === 'dark') appearance = saved.appearance;
    if (['jade', 'ocean', 'iris', 'amber', 'rose', 'graphite'].includes(saved?.accent)) accent = saved.accent;
  } catch {}
  const dark = appearance === 'dark' || (appearance === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.appearance = appearance;
  root.dataset.accent = accent;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.colorScheme = dark ? 'dark' : 'light';
  const surfaces = {
    jade: ['#f5f7f6', '#111b16'], ocean: ['#f3f8fa', '#101a1e'], iris: ['#f7f5fb', '#18151e'],
    amber: ['#fbf7f0', '#1c1810'], rose: ['#fcf5f6', '#1c1418'], graphite: ['#f5f6f7', '#15191d'],
  };
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', surfaces[accent][dark ? 1 : 0]);
})();
