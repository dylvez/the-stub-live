import { MapPin, Navigation } from 'lucide-react';
import { Button } from '@/components/ui';
import { useLocation } from '@/contexts/LocationContext';

interface ChooseLocationPromptProps {
  /** The heading's level on the screen it sits in. */
  headingLevel?: 'h1' | 'h2';
  /** What finding shows near them is for, in a few words, e.g. "see shows near you". */
  purpose?: string;
}

/**
 * Shown where the app needs a place and the person has not given one. The app never guesses a
 * starting city: it asks, and offers both ways to answer. Sharing a location only happens when
 * they press the button, so the browser's permission prompt never appears unasked.
 */
export function ChooseLocationPrompt({ headingLevel = 'h2', purpose = 'see shows near you' }: ChooseLocationPromptProps): React.JSX.Element {
  const { detectLocation, isDetecting, detectError, openPicker } = useLocation();
  const Heading = headingLevel;
  return (
    <section aria-labelledby="choose-place-h" className="mb-6 rounded-lg border-2 border-stub-border-light bg-stub-surface p-5">
      <Heading id="choose-place-h" className="sb-display text-3xl text-stub-text">Where are you?</Heading>
      <p className="mt-2 max-w-prose text-sm text-stub-text">
        Choose a city, or share your location, to {purpose}. It stays in this browser, and you can change it any time with the place name at the top.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" onClick={openPicker} icon={<MapPin className="w-4 h-4" aria-hidden="true" />}>
          Choose a city
        </Button>
        <Button variant="secondary" onClick={() => void detectLocation()} loading={isDetecting} icon={<Navigation className="w-4 h-4" aria-hidden="true" />}>
          {isDetecting ? 'Finding you…' : 'Use my location'}
        </Button>
      </div>
      <p role="status" className="mt-2 text-sm text-stub-muted">{detectError ?? ''}</p>
    </section>
  );
}
