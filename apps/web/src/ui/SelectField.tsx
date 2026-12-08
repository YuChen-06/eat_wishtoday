import { forwardRef, useState } from 'react';
import * as Select from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';

type Props = {
  id?: string; label: string; value: string; disabled?: boolean; required?: boolean; name?: string;
  options: { value: string; label: string }[];
  onValueChange: (value: string) => void;
};
// Radix reserves the empty string for clearing; domain filters still use it for "all".
const EMPTY = '__all__';
export const SelectField = forwardRef<HTMLButtonElement, Props>(function SelectField({ id, label, value, disabled, required, name, options, onValueChange }, ref) {
  const [open, setOpen] = useState(false);
  return <Select.Root open={open} onOpenChange={setOpen} value={value || EMPTY} onValueChange={value => { onValueChange(value === EMPTY ? '' : value); setOpen(false); }} disabled={disabled} required={required} name={name}>
    <Select.Trigger ref={ref} id={id} aria-label={label} aria-required={required || undefined} className="select-trigger"><Select.Value/><Select.Icon><ChevronDown size={18} aria-hidden="true"/></Select.Icon></Select.Trigger>
    <Select.Portal><Select.Content className="select-content" position="popper" sideOffset={6} collisionPadding={12}>
      <Select.ScrollUpButton className="select-scroll">向上滚动</Select.ScrollUpButton>
      <Select.Viewport>{options.map(option => <Select.Item key={option.value} value={option.value || EMPTY} className="select-item"><Select.ItemText>{option.label}</Select.ItemText><Select.ItemIndicator><Check size={18} aria-hidden="true"/></Select.ItemIndicator></Select.Item>)}</Select.Viewport>
      <Select.ScrollDownButton className="select-scroll">向下滚动</Select.ScrollDownButton>
    </Select.Content></Select.Portal>
  </Select.Root>;
});
