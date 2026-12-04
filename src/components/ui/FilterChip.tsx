import type { ReactNode } from 'react';

type ChipColor = 'amber' | 'cyan' | 'coral';

interface FilterChipProps {
  label: string;
  isActive: boolean;
  onClick: () => void;
  icon?: ReactNode;
  count?: number;
  activeColor?: ChipColor;
}

const activeStyles: Record<ChipColor, string> = {
  amber: 'bg-stub-amber text-stub-bg font-semibold',
  cyan: 'bg-stub-amber text-stub-bg font-semibold',
  coral: 'bg-stub-amber text-stub-bg font-semibold',
};

export function FilterChip({
  label,
  isActive,
  onClick,
  icon,
  count,
  activeColor = 'cyan',
}: FilterChipProps): React.JSX.Element {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      onClick={onClick}
      className={`min-h-8 px-3 py-1 text-xs rounded-md border-2 whitespace-nowrap transition-colors inline-flex items-center gap-1.5 font-medium
        ${isActive
          ? `${activeStyles[activeColor]} border-stub-amber forced-colors:underline`
          : 'bg-transparent text-stub-text border-stub-border-light hover:border-stub-text'
        }`}
    >
      {icon && <span className="shrink-0">{icon}</span>}
      {label}
      {count !== undefined && (
        <span className="text-xs">{count}</span>
      )}
    </button>
  );
}
