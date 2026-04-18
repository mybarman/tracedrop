import type { ReactNode } from 'react';
import type { RecorderViewModel } from './types';

export function IconButton({
  active = false,
  ariaLabel,
  disabled = false,
  icon,
  large = false,
  onClick,
  tooltip,
  variant = 'default',
}: {
  active?: boolean;
  ariaLabel: string;
  disabled?: boolean;
  icon: ReactNode;
  large?: boolean;
  onClick: () => void;
  tooltip: string;
  variant?: 'default' | 'primary' | 'danger';
}) {
  return (
    <button
      aria-label={ariaLabel}
      className={[
        'trace-drop-icon-button',
        `trace-drop-icon-button-${variant}`,
        large ? 'trace-drop-icon-button-large' : '',
        active ? 'trace-drop-icon-button-active' : '',
      ].filter(Boolean).join(' ')}
      data-tooltip={tooltip}
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      {icon}
    </button>
  );
}

export function StateDot({ state }: { state: RecorderViewModel['state'] }) {
  return <span className={`trace-drop-state-dot trace-drop-state-${state}`} title={state} />;
}

function BaseIcon({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden="true" fill="none" height="18" viewBox="0 0 24 24" width="18">
      {children}
    </svg>
  );
}

export function CursorIcon() {
  return (
    <BaseIcon>
      <path
        d="M7 4.5v13.8l3.6-3.1 2.4 4.3 2.4-1.4-2.4-4.2 4.7-.7L7 4.5Z"
        fill="currentColor"
      />
    </BaseIcon>
  );
}

export function MinimizeIcon() {
  return (
    <BaseIcon>
      <path d="M6 12h12" stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
    </BaseIcon>
  );
}

export function CloseIcon() {
  return (
    <BaseIcon>
      <path d="M7 7l10 10M17 7L7 17" stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
    </BaseIcon>
  );
}

export function ExpandIcon() {
  return (
    <BaseIcon>
      <path d="M8 4H4v4M16 4h4v4M8 20H4v-4M20 20h-4v-4" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
      <path d="M9 9l-5-5M15 9l5-5M9 15l-5 5M15 15l5 5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
    </BaseIcon>
  );
}

export function ClockIcon() {
  return (
    <BaseIcon>
      <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 7.8v4.8l3 1.8" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
    </BaseIcon>
  );
}

export function RecordIcon() {
  return (
    <BaseIcon>
      <circle cx="12" cy="12" fill="currentColor" r="5.5" />
    </BaseIcon>
  );
}

export function StopIcon() {
  return (
    <BaseIcon>
      <rect fill="currentColor" height="9" rx="1.8" width="9" x="7.5" y="7.5" />
    </BaseIcon>
  );
}
