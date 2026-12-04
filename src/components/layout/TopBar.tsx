import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, LogIn } from 'lucide-react';
import { Button } from '@/components/ui';
import { LocationChip, LocationPicker } from '@/components/location';
import { useLocation } from '@/contexts/LocationContext';
import { useAuth } from '@/contexts/AuthContext';

export function TopBar(): React.JSX.Element {
  const { location, isDetecting, detectError, setLocation, detectLocation } = useLocation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-20 bg-stub-bg border-b border-stub-border-light">
        <div className="flex items-center justify-between gap-2 px-4 py-2 max-w-5xl mx-auto">
          <button
            onClick={() => {
              if (window.location.pathname === '/') {
                // Already on home — force full reload to reset state
                window.location.reload();
              } else {
                navigate('/');
              }
            }}
            aria-label="The Stub Live, home"
            className="flex min-h-11 shrink-0 items-center gap-2"
          >
            <img width={28} height={28} src="/images/logo-stub-v4.jpg" alt="" className="h-7 w-7 rounded-md" />
            <span className="hidden min-[360px]:inline font-display text-lg font-extrabold uppercase leading-none tracking-wide text-stub-text whitespace-nowrap">
              The Stub Live
            </span>
          </button>

          <LocationChip
            city={location.city}
            state={location.state}
            isDetecting={isDetecting}
            onClick={() => setPickerOpen(true)}
          />

          <div className="flex items-center gap-1">
            {user ? (
              <>
                <button
                  onClick={() => navigate('/search')}
                  type="button"
                  className="inline-flex h-11 w-11 items-center justify-center text-stub-muted hover:text-stub-text transition-colors rounded-md hover:bg-stub-surface"
                  aria-label="Search"
                >
                  <Search className="w-5 h-5" aria-hidden="true" />
                </button>
                <button
                  onClick={() => navigate('/profile')}
                  type="button"
                  aria-label="Your profile"
                  className="h-9 w-9 shrink-0 rounded-md overflow-hidden border-2 border-stub-border-light hover:border-stub-amber transition-colors"
                >
                  {user.photoURL ? (
                    <img src={user.photoURL} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="w-full h-full bg-stub-amber flex items-center justify-center">
                      <span className="font-display text-base font-extrabold text-stub-bg">
                        {(user.displayName ?? 'U').charAt(0)}
                      </span>
                    </div>
                  )}
                </button>
              </>
            ) : (
              <Button variant="primary" size="sm"
                onClick={() => navigate('/login')}
                icon={<LogIn className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                Sign In
              </Button>
            )}
          </div>
        </div>
      </header>

      <LocationPicker
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        currentLocation={location}
        onSelect={setLocation}
        onDetect={detectLocation}
        isDetecting={isDetecting}
        detectError={detectError}
      />
    </>
  );
}
