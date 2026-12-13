import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MoreHorizontal } from 'lucide-react';

type ActionMenuItem = { label: string; onSelect: () => void; disabled?: boolean; danger?: boolean };

export function ActionMenu({ label, items }: { label: string; items: ActionMenuItem[] }) {
  return <DropdownMenu.Root>
    <DropdownMenu.Trigger className="action-menu-trigger" aria-label={label}><MoreHorizontal size={18} aria-hidden="true"/></DropdownMenu.Trigger>
    <DropdownMenu.Portal><DropdownMenu.Content className="action-menu-content" align="end" sideOffset={4} collisionPadding={12} onEscapeKeyDown={event => event.stopPropagation()}>
      {items.map(item => <DropdownMenu.Item key={item.label} className={item.danger ? 'danger-button' : undefined} disabled={item.disabled} onSelect={item.onSelect}>{item.label}</DropdownMenu.Item>)}
    </DropdownMenu.Content></DropdownMenu.Portal>
  </DropdownMenu.Root>;
}
