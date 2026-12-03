import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { MotionConfig } from 'framer-motion';
import { AppShell } from '@/components/layout';
import { AuthProvider } from '@/contexts/AuthContext';
import { LocationProvider } from '@/contexts/LocationContext';
import { MyStubsProvider } from '@/features/journal/MyStubsProvider';
import { RequireAuth } from '@/components/auth/RequireAuth';

const DiscoveryPage = lazy(() => import('@/features/discovery/DiscoveryPage').then((m) => ({ default: m.DiscoveryPage })));
const SearchPage = lazy(() => import('@/features/discovery/SearchPage').then((m) => ({ default: m.SearchPage })));
const ArtistPage = lazy(() => import('@/features/artist/ArtistPage').then((m) => ({ default: m.ArtistPage })));
const ShowsPage = lazy(() => import('@/features/journal/ShowsPage').then((m) => ({ default: m.ShowsPage })));
const CreateStubPage = lazy(() => import('@/features/journal/CreateStubPage').then((m) => ({ default: m.CreateStubPage })));
const VenuePage = lazy(() => import('@/features/venues/VenuePage').then((m) => ({ default: m.VenuePage })));
const ProfilePage = lazy(() => import('@/features/social/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const LoginPage = lazy(() => import('@/features/auth/LoginPage').then((m) => ({ default: m.LoginPage })));
const ShowPage = lazy(() => import('@/features/journal/ShowPage').then((m) => ({ default: m.ShowPage })));
const UserProfilePage = lazy(() => import('@/features/social/UserProfilePage').then((m) => ({ default: m.UserProfilePage })));
const ImportPage = lazy(() => import('@/features/journal/ImportPage').then((m) => ({ default: m.ImportPage })));
const MakePage = lazy(() => import('@/features/make/MakePage').then((m) => ({ default: m.MakePage })));
const WrappedPage = lazy(() => import('@/features/make/WrappedPage').then((m) => ({ default: m.WrappedPage })));
const PlaylistsPage = lazy(() => import('@/features/make/PlaylistsPage').then((m) => ({ default: m.PlaylistsPage })));
const StatsPage = lazy(() => import('@/features/journal/StatsPage').then((m) => ({ default: m.StatsPage })));
const AskStubPage = lazy(() => import('@/features/recommendations/AskStubPage').then((m) => ({ default: m.AskStubPage })));
const EventPage = lazy(() => import('@/features/event/EventPage').then((m) => ({ default: m.EventPage })));

function LoadingSpinner(): React.JSX.Element {
  return (
    <div className="flex items-center justify-center h-64">
      <div className="w-8 h-8 border-2 border-stub-amber border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

export default function App(): React.JSX.Element {
  return (
    <HelmetProvider>
    {/* Animations follow the device's Reduce Motion setting. */}
    <MotionConfig reducedMotion="user">
    <AuthProvider>
    <MyStubsProvider>
      <LocationProvider>
      <BrowserRouter>
        <Suspense fallback={<LoadingSpinner />}>
          <Routes>
            {/* Login — no shell */}
            <Route path="/login" element={<LoginPage />} />

            {/* App shell routes */}
            <Route element={<AppShell />}>
              {/* Public */}
              <Route path="/" element={<DiscoveryPage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/artist/:id" element={<ArtistPage />} />
              <Route path="/event/:id" element={<EventPage />} />
              <Route path="/venue/:id" element={<VenuePage />} />
              <Route path="/stub/:id" element={<ShowPage />} />
              <Route path="/user/:id" element={<UserProfilePage />} />

              {/* Protected — require sign-in */}
              <Route path="/create" element={<RequireAuth><CreateStubPage /></RequireAuth>} />
              <Route path="/stubs" element={<RequireAuth><ShowsPage /></RequireAuth>} />
              <Route path="/stubs/stats" element={<RequireAuth><StatsPage /></RequireAuth>} />
              <Route path="/stubs/import" element={<RequireAuth><ImportPage /></RequireAuth>} />
              <Route path="/make" element={<RequireAuth><MakePage /></RequireAuth>} />
              <Route path="/make/wrapped" element={<RequireAuth><WrappedPage /></RequireAuth>} />
              <Route path="/make/playlists" element={<RequireAuth><PlaylistsPage /></RequireAuth>} />
              {/* The stats page used to live here. */}
              <Route path="/analytics" element={<Navigate to="/stubs/stats" replace />} />
              <Route path="/ask" element={<RequireAuth><AskStubPage /></RequireAuth>} />
              <Route path="/profile" element={<RequireAuth><ProfilePage /></RequireAuth>} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
      </LocationProvider>
    </MyStubsProvider>
    </AuthProvider>
    </MotionConfig>
    </HelmetProvider>
  );
}
