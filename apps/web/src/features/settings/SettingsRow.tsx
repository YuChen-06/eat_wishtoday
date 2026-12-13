import type { MouseEventHandler, ReactNode } from 'react';
import { Link } from 'react-router';
import { ChevronRight, ExternalLink } from 'lucide-react';

type Props = {
  icon: ReactNode;
  label: string;
  value?: string;
  ariaLabel?: string;
  disabled?: boolean;
  to?: string;
  href?: string;
  onClick?: MouseEventHandler<HTMLButtonElement>;
};

/**
 * One full-width settings row. Every visual variant keeps the same 44px+ target,
 * left icon, current value and a right affordance.
 */
export function SettingsRow({ icon, label, value, ariaLabel, disabled, to, href, onClick }: Props) {
  const content = <>
    <span className="settings-row-icon" aria-hidden="true">{icon}</span>
    <span className="settings-row-label">{label}</span>
    {value ? <span className="settings-row-value">{value}</span> : <span/>}
    <span className="settings-row-affordance" aria-hidden="true">{href ? <ExternalLink size={18}/> : <ChevronRight size={18}/>}</span>
  </>;
  if (href) return <a className="settings-row" href={href} target="_blank" rel="noopener noreferrer" aria-label={ariaLabel}>{content}</a>;
  if (to) return <Link className="settings-row" to={to} aria-label={ariaLabel}>{content}</Link>;
  return <button className="settings-row" type="button" aria-label={ariaLabel} disabled={disabled} onClick={onClick}>{content}</button>;
}
