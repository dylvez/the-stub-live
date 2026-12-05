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
      className="flex min-h-9 min-w-0 items-center gap-1.5 px-2.5 border border-stub-border-light rounded-md
        font-mono text-xs text-stub-text hover:border-stub-text transition-colors"
    >
      {isDetecting ? (
        <BrandedSpinner size={14} className="text-stub-amber" />
      ) : (
        <MapPin className="w-3.5 h-3.5 text-stub-amber" aria-hidden="true" />
      )}
      {city && <span className="sr-only">Location: </span>}
      <span className="max-w-[9.5rem] truncate">
        {isDetecting ? 'Finding you…' : city || 'Choose a place'}
      </span>
      {!isDetecting && city && state && <span className="sr-only">, {state}</span>}
      {city && <span className="sr-only">, change</span>}
      <ChevronDown className="w-3 h-3" aria-hidden="true" />
    </button>
  );
}
