import { MapPin, ChevronDown } from 'lucide-react';
import { BrandedSpinner } from '@/components/ui/BrandedSpinner';

interface LocationChipProps {
  city: string;
  state: string;
  isDetecting?: boolean;
  onClick: () => void;
}

export function LocationChip({ city, state, isDetecting, onClick }: LocationChipProps): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      className="flex min-h-8 items-center gap-1.5 px-3 py-1.5 bg-stub-surface border border-stub-border-light rounded-full
        text-xs text-stub-muted hover:text-stub-text hover:border-stub-amber/50 transition-colors"
    >
      {isDetecting ? (
        <BrandedSpinner size={14} className="text-stub-amber" />
      ) : (
        <MapPin className="w-3.5 h-3.5 text-stub-amber" aria-hidden="true" />
      )}
      <span className="sr-only">Location: </span>
      <span className="max-w-[120px] truncate">
        {isDetecting ? 'Finding you…' : `${city}, ${state}`}
      </span>
      <span className="sr-only">, change</span>
      <ChevronDown className="w-3 h-3" aria-hidden="true" />
    </button>
  );
}
