import type { ReactNode } from 'react';
import * as Select from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';

export function SettingsSelectRow({ id, label, icon, value, disabled, options, onValueChange }: {
  id?: string;
  label: string;
  icon: ReactNode;
  value: string;
  disabled?: boolean;
  options: { value: string; label: string }[];
  onValueChange: (value: string) => void;
}) {
  return <Select.Root value={value} onValueChange={onValueChange} disabled={disabled}>
    <Select.Trigger id={id} aria-label={label} className="settings-row settings-row-select">
      <span className="settings-row-icon" aria-hidden="true">{icon}</span>
      <span className="settings-row-label">{label}</span>
      <span className="settings-row-value"><Select.Value/></span>
      <Select.Icon className="settings-row-affordance"><ChevronDown size={18} aria-hidden="true"/></Select.Icon>
    </Select.Trigger>
    <Select.Portal>
      <Select.Content className="select-content" position="popper" sideOffset={6} collisionPadding={12}>
        <Select.ScrollUpButton className="select-scroll">向上滚动</Select.ScrollUpButton>
        <Select.Viewport>
          {options.map(option => <Select.Item key={option.value} value={option.value} className="select-item">
            <Select.ItemText>{option.label}</Select.ItemText>
            <Select.ItemIndicator><Check size={18} aria-hidden="true"/></Select.ItemIndicator>
          </Select.Item>)}
        </Select.Viewport>
        <Select.ScrollDownButton className="select-scroll">向下滚动</Select.ScrollDownButton>
      </Select.Content>
    </Select.Portal>
  </Select.Root>;
}
