type Props = { error: string | null; catalogError: string | null; catalogSource: 'network' | 'cache' | 'none'; cachedAt: string | null; onRetry: () => void };

function cacheAge(stamp: string | null) {
  if (!stamp || !Number.isFinite(Date.parse(stamp))) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(stamp)) / 60_000));
  if (minutes < 1) return '刚刚保存';
  if (minutes < 60) return `${minutes} 分钟前保存`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} 小时前保存` : `${Math.floor(hours / 24)} 天前保存`;
}

export function StatusSlot({ error, catalogError, catalogSource, cachedAt, onRetry }: Props) {
  const age = cacheAge(cachedAt);
  return <>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {catalogError && <div className="error-banner" role="alert"><p>{catalogError}</p><button className="text-button" onClick={onRetry}>重试</button></div>}
    {catalogSource === 'cache' && <div className="status-banner student-status" role="status"><span>离线菜单{age && ` · ${age}`}</span><button className="text-button" onClick={onRetry}>重新加载</button></div>}
  </>;
}
