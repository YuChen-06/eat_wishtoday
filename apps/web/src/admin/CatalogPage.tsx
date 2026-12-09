import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { ApiError, errorMessage, requestJson } from '../api-client';
import { formatOfferingPrice } from '../display-semantics';
import { ActionMenu } from '../ui/ActionMenu';
import { useFeedback } from '../ui/Feedback';
import { SelectField } from '../ui/SelectField';
import { CatalogMediaManager } from './CatalogMediaManager';
import { DataTable, type Column } from './DataTable';
import { OfferingDetails } from './OfferingDetails';
import { configs, isResource, resources, rowLabel, statusLabel, type CatalogPage as Page, type Field, type Resource, type Row } from './catalog-config';

const sortKeys: Record<Resource, Record<string, string>> = {
  campuses: { name: 'name', sortOrder: 'sortOrder' },
  canteens: { name: 'name', sortOrder: 'sortOrder' },
  floors: { label: 'label', sortOrder: 'sortOrder' },
  stalls: { name: 'name', sortOrder: 'sortOrder' },
  dishes: { name: 'name' },
  offerings: { dishId: 'dishName', stallId: 'stallName', price: 'price' },
};

type Lists = Partial<Record<Resource, Row[]>>;
type Editor = { mode: 'create' } | { mode: 'edit'; row: Row };
type Changes = { enabled?: boolean; archived?: boolean };

export function CatalogPage() {
  const { resource: param } = useParams();
  if (!isResource(param)) return <Navigate to="/admin/catalog/offerings" replace/>;
  return <CatalogResource key={param} resource={param}/>;
}

function CatalogResource({ resource }: { resource: Resource }) {
  const navigate = useNavigate();
  const notify = useFeedback();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const enabled = params.get('enabled') ?? '';
  const archived = params.get('archived') ?? 'false';
  const defaultSort = resource === 'offerings' ? 'dishName' : '';
  const sort = params.get('sort') ?? defaultSort;
  const stallId = resource === 'offerings' ? params.get('stallId') ?? '' : '';
  const config = configs[resource];
  const [search, setSearch] = useState(query);
  const [rows, setRows] = useState<Row[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lists, setLists] = useState<Lists>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<Editor | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [archiveTargets, setArchiveTargets] = useState<Row[] | null>(null);
  const [availabilityTarget, setAvailabilityTarget] = useState<Row | null>(null);
  const [mediaTarget, setMediaTarget] = useState<Row | null>(null);
  const [menuEntry, setMenuEntry] = useState({ dishKey: '', dishName: '', pricingMode: 'fixed', price: '', pricingNote: '' });
  useEffect(() => { setError(''); }, [values]);
  const searchInput = useRef<HTMLInputElement>(null);
  const version = useRef(0);

  const setParam = (key: string, value: string, fallback = '') => setParams(current => {
    const next = new URLSearchParams(current);
    if (value === fallback) next.delete(key); else next.set(key, value);
    return next;
  }, { replace: true });

  useEffect(() => { setSearch(query); }, [query]);
  useEffect(() => { const timer = setTimeout(() => { if (search !== query) setParam('q', search.trim()); }, 250); return () => clearTimeout(timer); }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async (cursor?: string) => {
    const current = ++version.current;
    setLoading(true); setError('');
    if (!cursor) setNextCursor(null);
    const search = new URLSearchParams({ limit: '100', archived });
    if (query) search.set('q', query);
    if (enabled) search.set('enabled', enabled);
    if (sort) search.set('sort', sort);
    if (stallId) search.set('stallId', stallId);
    if (cursor) search.set('cursor', cursor);
    try {
      const page = (await requestJson<Page>(`/api/v1/admin/catalog/${resource}?${search}`)).data;
      if (current !== version.current) return;
      setRows(existing => cursor ? [...existing, ...page.items] : page.items);
      setNextCursor(page.nextCursor);
      if (!cursor) setSelected(new Set());
    } catch (failure) {
      if (current !== version.current) return;
      setError(errorMessage(failure, '目录加载失败'));
      if (!cursor) setRows([]);
    } finally { if (current === version.current) setLoading(false); }
  }, [archived, enabled, query, resource, sort, stallId]);
  useEffect(() => { void load(); }, [load]);

  // Parent rows give readable names to ids and options to the create form.
  // Offering rows already carry names; their parents load only for the create form or the stall menu header.
  const creating = editor?.mode === 'create';
  const parents = useMemo(() => resource === 'offerings'
    ? [...(creating ? ['dishes'] as Resource[] : []), ...(creating || stallId ? ['stalls', 'floors', 'canteens', 'campuses'] as Resource[] : [])]
    : [...new Set([...config.fields.flatMap(field => field.kind === 'parent' ? [field.resource!] : []), ...(resource === 'stalls' ? ['canteens', 'campuses'] as Resource[] : []), ...(resource === 'floors' ? ['campuses'] as Resource[] : [])])], [config, creating, resource, stallId]);
  useEffect(() => {
    let cancelled = false;
    for (const parent of parents.filter(kind => !lists[kind])) void (async () => {
      const items: Row[] = []; let cursor: string | null = null;
      do {
        const search = new URLSearchParams({ archived: 'false', limit: '100' }); if (cursor) search.set('cursor', cursor);
        const page: Page = (await requestJson<Page>(`/api/v1/admin/catalog/${parent}?${search}`)).data;
        items.push(...page.items); cursor = page.nextCursor;
      } while (cursor && items.length < 2000 && !cancelled);
      if (!cancelled) setLists(current => ({ ...current, [parent]: items }));
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [parents]); // eslint-disable-line react-hooks/exhaustive-deps -- lists only gates refetching
  const find = (kind: Resource, id: unknown) => lists[kind]?.find(row => row.id === id);
  const stallPath = (stall: Row | undefined) => {
    if (!stall) return '';
    const floor = find('floors', stall.floorId); const canteen = find('canteens', floor?.canteenId); const campus = find('campuses', canteen?.campusId);
    return [campus?.name, canteen?.name, floor?.label, stall.name].filter(Boolean).join(' · ');
  };
  const parentLabel = (field: Field, id: unknown) => {
    const row = find(field.resource!, id);
    if (!row) return '—';
    if (field.resource === 'stalls') return stallPath(row);
    if (field.resource === 'dishes') return [row.name, row.canonicalKey].filter(Boolean).join(' · ');
    if (field.resource === 'floors') return [find('canteens', row.canteenId)?.name, row.label].filter(Boolean).join(' · ');
    return rowLabel(row);
  };
  const menuStall = stallId ? find('stalls', stallId) : undefined;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && !target.isContentEditable) { event.preventDefault(); searchInput.current?.focus(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);

  const columns: Column<Row>[] = resource === 'offerings'
    ? [
      { key: 'dishId', header: '菜品', sortKey: 'dishName', cell: row => String(row.dishName ?? parentLabel(config.fields[0]!, row.dishId)) },
      { key: 'stallId', header: '窗口', sortKey: 'stallName', cell: row => [row.canteenName, row.stallName].filter(Boolean).join(' · ') || parentLabel(config.fields[1]!, row.stallId) },
      { key: 'price', header: '价格', sortKey: 'price', numeric: true, cell: row => row.pricingMode === 'variable' ? formatOfferingPrice({ price: null, currency: 'CNY', pricingMode: 'variable', pricingNote: row.pricingNote as string | null }) : row.currentPrice ? `¥${row.currentPrice}` : <span className="admin-missing">价格待补</span> },
      { key: 'status', header: '状态', cell: row => <span className="admin-status" data-status={row.archivedAt ? 'archived' : row.enabled ? 'enabled' : 'disabled'}>{statusLabel(row)}</span> },
    ]
    : [
      ...config.fields.filter(field => field.listed !== false).map(field => ({
        key: field.key, header: field.label, sortKey: sortKeys[resource][field.key], numeric: field.kind === 'number',
        cell: (row: Row) => field.kind === 'parent' ? parentLabel(field, row[field.key]) : Array.isArray(row[field.key]) ? (row[field.key] as string[]).join('、') || '—' : String(row[field.key] ?? '—'),
      })),
      { key: 'status', header: '状态', cell: (row: Row) => <span className="admin-status" data-status={row.archivedAt ? 'archived' : row.enabled ? 'enabled' : 'disabled'}>{statusLabel(row)}</span> },
    ];

  function openEditor(next: Editor) {
    setError('');
    setEditor(next);
    if (next.mode === 'create') setValues({ sortOrder: '0', pricingMode: 'fixed', ...(stallId ? { stallId } : {}) });
    else setValues(Object.fromEntries(config.fields.filter(field => field.kind !== 'parent').map(field => [field.key, Array.isArray(next.row[field.key]) ? (next.row[field.key] as string[]).join('\n') : String(next.row[field.key] ?? '')])));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editor) return;
    const missing = editor.mode === 'create' && config.fields.find(field => field.kind === 'parent' && !values[field.key]);
    if (missing) { setError(`请选择${missing.label}`); return; }
    const body: Record<string, unknown> = {};
    for (const field of config.fields) {
      if (field.kind === 'parent') { if (editor.mode === 'create') body[field.key] = values[field.key]; }
      else if (field.key === 'pricingNote') { if (values.pricingMode === 'variable') body.pricingNote = values.pricingNote?.trim() || null; }
      else if (field.kind === 'number') body[field.key] = Number(values[field.key] || 0);
      else if (field.kind === 'lines') body[field.key] = (values[field.key] ?? '').split('\n').map(line => line.trim()).filter(Boolean);
      else if (values[field.key] !== undefined) body[field.key] = values[field.key];
    }
    setBusy(true);
    try {
      await requestJson(editor.mode === 'create' ? `/api/v1/admin/catalog/${resource}` : `/api/v1/admin/catalog/${resource}/${editor.row.id}`, { method: editor.mode === 'create' ? 'POST' : 'PATCH', headers: editor.mode === 'edit' ? { 'if-match': `"${editor.row.revision}"` } : {}, body: JSON.stringify(body) });
      notify(editor.mode === 'create' ? '已创建' : '已保存');
      setEditor(null); await load();
    } catch (failure) { setError(errorMessage(failure, '保存失败')); }
    finally { setBusy(false); }
  }
  async function patchRow(row: Row, body: Record<string, unknown>, done: string) {
    setBusy(true); setError('');
    try { await requestJson(`/api/v1/admin/catalog/${resource}/${row.id}`, { method: 'PATCH', headers: { 'if-match': `"${row.revision}"` }, body: JSON.stringify(body) }); notify(done); await load(); }
    catch (failure) { setError(errorMessage(failure, '更新失败')); }
    finally { setBusy(false); }
  }
  async function bulk(targets: Row[], changes: Changes, done: string) {
    setBusy(true); setError('');
    try {
      await requestJson(`/api/v1/admin/catalog/${resource}`, { method: 'PATCH', body: JSON.stringify({ items: targets.map(row => ({ id: row.id, revision: row.revision, changes })) }) });
      notify(`${done} ${targets.length} 项`); await load();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 412) { notify('部分记录已被修改，已刷新列表'); await load(); }
      else setError(errorMessage(failure, '批量更新失败'));
    } finally { setBusy(false); }
  }
  async function addMenuEntry(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await requestJson(`/api/v1/admin/stalls/${stallId}/menu-items`, { method: 'POST', body: JSON.stringify({ dishKey: menuEntry.dishKey, dishName: menuEntry.dishName, pricingMode: menuEntry.pricingMode, ...(menuEntry.pricingMode === 'variable' ? { pricingNote: menuEntry.pricingNote.trim() || null } : menuEntry.price !== '' ? { price: menuEntry.price } : {}) }) });
      setMenuEntry({ dishKey: '', dishName: '', pricingMode: 'fixed', price: '', pricingNote: '' }); notify('已添加菜品'); await load();
    } catch (failure) { setError(errorMessage(failure, '添加失败')); }
    finally { setBusy(false); }
  }

  const selectedRows = rows.filter(row => selected.has(row.id));
  const rowActions = (row: Row) => <>
    {resource === 'stalls' && <button className="text-button" disabled={!!row.archivedAt} onClick={() => navigate(`/admin/catalog/offerings?stallId=${row.id}`)}>菜单</button>}
    {resource === 'offerings' && <button className="text-button" disabled={!!row.archivedAt} onClick={() => setAvailabilityTarget(row)}>价格 / 排班</button>}
    <button className="text-button" disabled={busy || !!row.archivedAt} onClick={() => openEditor({ mode: 'edit', row })}>编辑</button>
    <ActionMenu label={`更多${config.label}操作`} items={[
      ...((resource === 'stalls' || resource === 'dishes' || resource === 'offerings') ? [{ label: '照片', onSelect: () => setMediaTarget(row) }] : []),
      { label: row.enabled ? '停用' : '启用', disabled: busy || !!row.archivedAt, onSelect: () => void patchRow(row, { enabled: !row.enabled }, row.enabled ? '已停用' : '已启用') },
      { label: row.archivedAt ? '恢复' : '归档', disabled: busy, danger: !row.archivedAt, onSelect: () => row.archivedAt ? void patchRow(row, { archived: false }, '已恢复') : setArchiveTargets([row]) },
    ]}/>
  </>;

  return <>
    <header className="admin-command-bar">
      <h2>{menuStall ? stallPath(menuStall) : config.label}</h2>
      <div className="admin-resource-tabs" role="tablist" aria-label="目录类别">{resources.map(key => <button key={key} role="tab" aria-selected={key === resource} onClick={() => navigate(`/admin/catalog/${key}`)}>{configs[key].label}</button>)}</div>
    </header>
    {stallId && <form className="admin-inline-form" aria-label="添加菜品" onSubmit={event => void addMenuEntry(event)}>
      <label>菜品名称<input required maxLength={200} value={menuEntry.dishName} onChange={event => setMenuEntry(current => ({ ...current, dishName: event.target.value }))}/></label>
      <label>菜品键<input required pattern="[a-z0-9][a-z0-9._-]{0,79}" value={menuEntry.dishKey} onChange={event => setMenuEntry(current => ({ ...current, dishKey: event.target.value }))}/></label>
      <label>价格方式<SelectField label="价格方式" value={menuEntry.pricingMode} onValueChange={pricingMode => setMenuEntry(current => ({ ...current, pricingMode, price: '' }))} options={[{ value: 'fixed', label: '固定价格' }, { value: 'variable', label: '现场定价' }]}/></label>
      {menuEntry.pricingMode === 'fixed' ? <label>价格（元）<input type="number" min="0" step="0.01" value={menuEntry.price} onChange={event => setMenuEntry(current => ({ ...current, price: event.target.value }))}/></label>
        : <label>计价说明<input maxLength={200} placeholder="¥1.48/50克" value={menuEntry.pricingNote} onChange={event => setMenuEntry(current => ({ ...current, pricingNote: event.target.value }))}/></label>}
      <button className="primary-button" disabled={busy}>添加</button>
      <button type="button" className="text-button" onClick={() => setParam('stallId', '')}>全部供应项</button>
    </form>}
    {selectedRows.length ? <div className="admin-toolbar admin-bulk-bar" role="toolbar" aria-label="批量操作">
      <strong>已选 {selectedRows.length} 项</strong>
      <button className="secondary-button" disabled={busy} onClick={() => void bulk(selectedRows, { enabled: true }, '已启用')}>启用</button>
      <button className="secondary-button" disabled={busy} onClick={() => void bulk(selectedRows, { enabled: false }, '已停用')}>停用</button>
      <button className="secondary-button danger-button" disabled={busy} onClick={() => setArchiveTargets(selectedRows)}>归档</button>
      <button className="text-button" onClick={() => setSelected(new Set())}>取消选择</button>
    </div> : <div className="admin-toolbar">
      <label className="search-field"><span className="sr-only">搜索{config.label}</span><input ref={searchInput} type="search" placeholder={`搜索${config.label}`} value={search} onChange={event => setSearch(event.target.value)}/><kbd aria-hidden="true">/</kbd></label>
      <SelectField label="启用状态" value={enabled} onValueChange={value => setParam('enabled', value)} options={[{ value: '', label: '全部' }, { value: 'true', label: '已启用' }, { value: 'false', label: '已停用' }]}/>
      <SelectField label="归档状态" value={archived} onValueChange={value => setParam('archived', value, 'false')} options={[{ value: 'false', label: '未归档' }, { value: 'true', label: '已归档' }, { value: '', label: '全部' }]}/>
      {!stallId && <button className="primary-button" onClick={() => openEditor({ mode: 'create' })}>新建{config.label}</button>}
    </div>}
    {error && !editor && <p className="error-banner" role="alert">{error}</p>}
    {rows.length ? <DataTable label={config.label} rows={rows} columns={columns} sort={sort} onSort={value => setParam('sort', value, defaultSort)} selected={selected} onSelectedChange={setSelected} isSelectable={row => !row.archivedAt} onOpen={row => { if (!row.archivedAt) openEditor({ mode: 'edit', row }); }} actions={rowActions}/>
      : !loading && <div className="empty-state"><h2>没有匹配的{config.label}</h2></div>}
    {nextCursor && <button className="secondary-button admin-load-more" disabled={loading} onClick={() => void load(nextCursor)}>加载更多</button>}

    <Dialog.Root open={!!editor} onOpenChange={open => { if (!open) setEditor(null); }}>
      <Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="admin-drawer" aria-describedby={undefined} onKeyDown={event => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') (event.currentTarget.querySelector('form') as HTMLFormElement | null)?.requestSubmit(); }}>
        <div className="admin-drawer-header"><Dialog.Title>{editor?.mode === 'create' ? `新建${config.label}` : `编辑${config.label}`}</Dialog.Title><Dialog.Close className="icon-button" aria-label="关闭"><X size={18} aria-hidden="true"/></Dialog.Close></div>
        {editor && <form className="admin-form" onSubmit={event => void save(event)}>
          {config.fields.filter(field => field.key !== 'pricingNote' || values.pricingMode === 'variable').map(field => <label key={field.key}>{field.label}{
            field.kind === 'choice' ? <SelectField label={field.label} value={values[field.key] ?? 'fixed'} onValueChange={value => setValues(current => ({ ...current, [field.key]: value }))} options={field.options ?? []}/>
            : field.kind === 'parent' ? editor.mode === 'create' && !(field.key === 'stallId' && stallId) ? <SelectField label={field.label} required value={values[field.key] ?? ''} onValueChange={value => setValues(current => ({ ...current, [field.key]: value }))} options={[{ value: '', label: '请选择' }, ...(lists[field.resource!] ?? []).filter(row => row.enabled).map(row => ({ value: row.id, label: parentLabel(field, row.id) }))]}/>
              : <span className="admin-immutable-value">{parentLabel(field, editor.mode === 'edit' ? editor.row[field.key] : stallId)}</span>
            : field.kind === 'textarea' || field.kind === 'lines' ? <><textarea rows={field.kind === 'textarea' ? 2 : 4} value={values[field.key] ?? ''} onChange={event => setValues(current => ({ ...current, [field.key]: event.target.value }))}/>{field.hint && <small className="quiet-note">{field.hint}</small>}</>
            : <input required={field.key !== 'pricingNote'} maxLength={field.key === 'pricingNote' ? 200 : undefined} placeholder={field.key === 'pricingNote' ? '¥1.48/50克' : undefined} type={field.kind === 'number' ? 'number' : 'text'} min={field.kind === 'number' ? -1000000 : undefined} max={field.kind === 'number' ? 1000000 : undefined} value={values[field.key] ?? ''} onChange={event => setValues(current => ({ ...current, [field.key]: event.target.value }))}/>
          }</label>)}
          {error && <p className="error-banner" role="alert">{error}</p>}
          <div className="admin-form-actions"><button className="primary-button" disabled={busy}>{busy ? '保存中…' : '保存'}</button><Dialog.Close className="secondary-button" type="button">取消</Dialog.Close></div>
        </form>}
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root>

    <Dialog.Root open={!!availabilityTarget || !!mediaTarget} onOpenChange={open => { if (!open) { setAvailabilityTarget(null); setMediaTarget(null); } }}>
      <Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="admin-drawer is-wide" aria-describedby={undefined}>
        <div className="admin-drawer-header"><Dialog.Title>{availabilityTarget ? `${availabilityTarget.dishName ?? ''} · 价格 / 排班` : mediaTarget ? `${rowLabel(mediaTarget)} · 照片` : ''}</Dialog.Title><Dialog.Close className="icon-button" aria-label="关闭"><X size={18} aria-hidden="true"/></Dialog.Close></div>
        {availabilityTarget && <OfferingDetails key={availabilityTarget.id} offering={availabilityTarget as Row & { dishName: string; stallName: string }}/>}
        {mediaTarget && <CatalogMediaManager key={mediaTarget.id} target={resource as 'stalls' | 'dishes' | 'offerings'} id={mediaTarget.id} label={rowLabel(mediaTarget)}/>}
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root>

    {archiveTargets && <AlertDialog.Root open onOpenChange={open => { if (!open) setArchiveTargets(null); }}><AlertDialog.Portal><AlertDialog.Overlay className="dialog-overlay"/><AlertDialog.Content className="result-sheet confirm-dialog">
      <AlertDialog.Title>{archiveTargets.length > 1 ? `归档 ${archiveTargets.length} 个${config.label}？` : `归档「${rowLabel(archiveTargets[0]!)}」？`}</AlertDialog.Title>
      <AlertDialog.Description>历史记录保留，可随时恢复。</AlertDialog.Description>
      <div className="dialog-actions"><AlertDialog.Cancel asChild><button className="secondary-button" type="button">取消</button></AlertDialog.Cancel><AlertDialog.Action asChild><button className="danger-button secondary-button" type="button" onClick={() => { const targets = archiveTargets; setArchiveTargets(null); if (targets.length > 1) void bulk(targets, { archived: true }, '已归档'); else void patchRow(targets[0]!, { archived: true }, '已归档'); }}>归档</button></AlertDialog.Action></div>
    </AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>}
  </>;
}
