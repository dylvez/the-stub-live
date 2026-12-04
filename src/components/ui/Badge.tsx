import type { ReactNode } from 'react';

type BadgeVariant = 'amber' | 'coral' | 'cyan' | 'muted';

interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  className?: string;
}

// A small printed label: mono capitals in a square-cornered box (Phase F).
const variantStyles: Record<BadgeVariant, string> = {
  amber: 'text-stub-amber border-stub-amber',
  coral: 'text-stub-coral border-stub-coral',
  cyan: 'text-stub-cyan border-stub-cyan',
  muted: 'text-stub-muted border-stub-border-light',
};

export function Badge({ children, variant = 'muted', className = '' }: BadgeProps): React.JSX.Element {
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 font-mono text-xs uppercase tracking-wide rounded-sm border
        ${variantStyles[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
