import type { BootstrapResponse } from '@eat/contracts';

type Props = {
  error: string | null;
  bootstrap: BootstrapResponse | null;
  catalogError: string | null;
  authFailure: string | null;
  accountError: string | null;
  favoriteError: string | null;
  sheetOpen: boolean;
  catalogLoading: boolean;
  catalogSource: 'network' | 'cache' | 'none';
  cachedAt: string | null;
  onRetry: () => void;
  onRetryAuth: () => void;
  onRetryFavorites: () => void;
};

export function StatusSlot(props: Props) {
  const { error, bootstrap, catalogError, authFailure, accountError, favoriteError, sheetOpen, catalogLoading, catalogSource, cachedAt, onRetry, onRetryAuth, onRetryFavorites } = props;
  if (catalogError || (error && !sheetOpen)) return <div className="error-banner" role="alert"><p>{catalogError ? `菜单暂时无法加载。${catalogError}` : error}</p>{(!bootstrap || catalogError) && <button className="text-button" onClick={onRetry}>重试</button>}</div>;
  if (!catalogLoading && catalogSource === 'cache') return <div className="status-banner" role="status">当前使用离线菜单，菜单可能已过期，供应和价格请到窗口确认{cachedAt && <small>保存于 {new Date(cachedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small>}<button className="text-button" onClick={onRetry}>重新加载</button></div>;
  if (authFailure) return <div className="error-banner" role="alert"><p>{authFailure}</p><button className="text-button" onClick={onRetryAuth}>重试</button></div>;
  if (accountError) return <div className="error-banner" role="alert"><p>{accountError}</p></div>;
  if (favoriteError && !sheetOpen) return <div className="error-banner" role="alert"><p>{favoriteError}</p><button className="text-button" onClick={onRetryFavorites}>重试收藏</button></div>;
  return null;
}
