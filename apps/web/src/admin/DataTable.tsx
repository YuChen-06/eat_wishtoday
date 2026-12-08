import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';

export type Column<T> = { key: string; header: string; cell: (row: T) => ReactNode; sortKey?: string; numeric?: boolean };

type Props<T extends { id: string }> = {
  label: string;
  rows: T[];
  columns: Column<T>[];
  /** Current server sort, e.g. `name` or `-price`. */
  sort?: string;
  onSort?: (sort: string) => void;
  selected?: Set<string>;
  onSelectedChange?: (selected: Set<string>) => void;
  isSelectable?: (row: T) => boolean;
  onOpen?: (row: T) => void;
  actions?: (row: T) => ReactNode;
};

/** Dense operations table: server-sorted headers, row selection, and j/k/x/Enter keyboard control. */
export function DataTable<T extends { id: string }>({ label, rows, columns, sort, onSort, selected, onSelectedChange, isSelectable = () => true, onOpen, actions }: Props<T>) {
  const body = useRef<HTMLTableSectionElement>(null);
  const selectable = rows.filter(isSelectable);
  const allSelected = !!selected && selectable.length > 0 && selectable.every(row => selected.has(row.id));
  const someSelected = !!selected && selectable.some(row => selected.has(row.id));
  const toggle = (row: T) => {
    if (!selected || !onSelectedChange || !isSelectable(row)) return;
    const next = new Set(selected);
    if (next.has(row.id)) next.delete(row.id); else next.add(row.id);
    onSelectedChange(next);
  };
  const focusRow = (index: number) => (body.current?.rows[Math.max(0, Math.min(rows.length - 1, index))] as HTMLElement | undefined)?.focus();
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: T, index: number) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'j' || event.key === 'ArrowDown') { event.preventDefault(); focusRow(index + 1); }
    else if (event.key === 'k' || event.key === 'ArrowUp') { event.preventDefault(); focusRow(index - 1); }
    else if (event.key === 'x' || event.key === ' ') { event.preventDefault(); toggle(row); }
    else if ((event.key === 'Enter' || event.key === 'e') && onOpen) { event.preventDefault(); onOpen(row); }
  };
  const header = (column: Column<T>) => {
    if (!column.sortKey || !onSort) return column.header;
    const direction = sort === column.sortKey ? 'ascending' : sort === `-${column.sortKey}` ? 'descending' : null;
    return <button type="button" className="admin-sort" onClick={() => onSort(direction === 'ascending' ? `-${column.sortKey}` : column.sortKey!)}>
      {column.header}{direction === 'ascending' ? <ArrowUp size={14} aria-hidden="true"/> : direction === 'descending' ? <ArrowDown size={14} aria-hidden="true"/> : null}
    </button>;
  };
  return <div className="admin-table-wrap"><table className="admin-table" aria-label={label}>
    <thead><tr>
      {selected && <th className="admin-select-cell"><input type="checkbox" aria-label="全选已加载的行" checked={allSelected} ref={input => { if (input) input.indeterminate = someSelected && !allSelected; }} onChange={() => onSelectedChange?.(allSelected ? new Set() : new Set(selectable.map(row => row.id)))}/></th>}
      {columns.map(column => <th key={column.key} className={column.numeric ? 'is-numeric' : undefined} aria-sort={!column.sortKey ? undefined : sort === column.sortKey ? 'ascending' : sort === `-${column.sortKey}` ? 'descending' : 'none'}>{header(column)}</th>)}
      {actions && <th><span className="sr-only">操作</span></th>}
    </tr></thead>
    <tbody ref={body}>{rows.map((row, index) => <tr key={row.id} tabIndex={0} aria-selected={selected ? selected.has(row.id) : undefined} onKeyDown={event => onKeyDown(event, row, index)}>
      {selected && <td className="admin-select-cell"><input type="checkbox" aria-label="选择" disabled={!isSelectable(row)} checked={selected.has(row.id)} onChange={() => toggle(row)}/></td>}
      {columns.map(column => <td key={column.key} className={column.numeric ? 'is-numeric' : undefined}>{column.cell(row)}</td>)}
      {actions && <td><div className="admin-row-actions">{actions(row)}</div></td>}
    </tr>)}</tbody>
  </table></div>;
}
