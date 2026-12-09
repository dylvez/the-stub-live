import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { MotionConfig } from 'framer-motion';
import { AppShell } from '@/components/layout';
import { ErrorBoundary } from '@/components/layout/ErrorBoundary';
import { AuthProvider } from '@/contexts/AuthContext';
import { LocationProvider } from '@/contexts/LocationContext';
import { MyStubsProvider } from '@/features/journal/MyStubsProvider';
import { RequireAuth } from '@/components/auth/RequireAuth';
import { RequireAdmin } from '@/features/admin/RequireAdmin';

import { PageUnavailable } from '@/components/layout/PageUnavailable';
import { NotFound } from '@/components/layout/NotFound';

/**
 * A screen whose code loads when first opened. If that load fails (offline, or a new release
 * replaced the file mid-visit), show a page that says so instead of a blank screen.
 */
function lazyPage(load: () => Promise<React.ComponentType>): React.LazyExoticComponent<React.ComponentType> {
  return lazy(async (): Promise<{ default: React.ComponentType }> => {
    try {
      return { default: await load() };
    } catch {
      return { default: PageUnavailable };
    }
  });
}

const DiscoveryPage = lazyPage(() => import('@/features/discovery/DiscoveryPage').then((m) => m.DiscoveryPage));
const SearchPage = lazyPage(() => import('@/features/discovery/SearchPage').then((m) => m.SearchPage));
const ArtistPage = lazyPage(() => import('@/features/artist/ArtistPage').then((m) => m.ArtistPage));
const ShowsPage = lazyPage(() => import('@/features/journal/ShowsPage').then((m) => m.ShowsPage));
const CreateStubPage = lazyPage(() => import('@/features/journal/CreateStubPage').then((m) => m.CreateStubPage));
const VenuePage = lazyPage(() => import('@/features/venues/VenuePage').then((m) => m.VenuePage));
const ProfilePage = lazyPage(() => import('@/features/social/ProfilePage').then((m) => m.ProfilePage));
const LoginPage = lazyPage(() => import('@/features/auth/LoginPage').then((m) => m.LoginPage));
const ShowPage = lazyPage(() => import('@/features/journal/ShowPage').then((m) => m.ShowPage));
const InvitePage = lazyPage(() => import('@/features/journal/InvitePage').then((m) => m.InvitePage));
const UserProfilePage = lazyPage(() => import('@/features/social/UserProfilePage').then((m) => m.UserProfilePage));
const ImportPage = lazyPage(() => import('@/features/journal/ImportPage').then((m) => m.ImportPage));
const MakePage = lazyPage(() => import('@/features/make/MakePage').then((m) => m.MakePage));
const WrappedPage = lazyPage(() => import('@/features/make/WrappedPage').then((m) => m.WrappedPage));
const PlaylistsPage = lazyPage(() => import('@/features/make/PlaylistsPage').then((m) => m.PlaylistsPage));
const StatsPage = lazyPage(() => import('@/features/journal/StatsPage').then((m) => m.StatsPage));
const PeoplePage = lazyPage(() => import('@/features/journal/PeoplePage').then((m) => m.PeoplePage));
const AskStubPage = lazyPage(() => import('@/features/recommendations/AskStubPage').then((m) => m.AskStubPage));
const EventPage = lazyPage(() => import('@/features/event/EventPage').then((m) => m.EventPage));
const TermsPage = lazyPage(() => import('@/features/legal/TermsPage').then((m) => m.TermsPage));
const PrivacyPage = lazyPage(() => import('@/features/legal/PrivacyPage').then((m) => m.PrivacyPage));
const AdminHomePage = lazyPage(() => import('@/features/admin/AdminHomePage').then((m) => m.AdminHomePage));
const RegionHealthPage = lazyPage(() => import('@/features/admin/RegionHealthPage').then((m) => m.RegionHealthPage));
const RegionSourcesPage = lazyPage(() => import('@/features/admin/RegionSourcesPage').then((m) => m.RegionSourcesPage));
const SourceFormPage = lazyPage(() => import('@/features/admin/SourceFormPage').then((m) => m.SourceFormPage));
const SourceShowsPage = lazyPage(() => import('@/features/admin/SourceShowsPage').then((m) => m.SourceShowsPage));
const RegionRoomsPage = lazyPage(() => import('@/features/admin/RegionRoomsPage').then((m) => m.RegionRoomsPage));
const RegionListingsPage = lazyPage(() => import('@/features/admin/RegionListingsPage').then((m) => m.RegionListingsPage));
const RegionLogPage = lazyPage(() => import('@/features/admin/RegionLogPage').then((m) => m.RegionLogPage));
const RegionSettingsPage = lazyPage(() => import('@/features/admin/RegionFormPage').then((m) => m.RegionSettingsPage));
const NewRegionPage = lazyPage(() => import('@/features/admin/RegionFormPage').then((m) => m.NewRegionPage));

/**
 * A page that starts afresh for each id. Without this, going from one artist straight to
 * another keeps the first one's videos, setlists and briefing on screen.
 */
function FreshFor({ page: Page }: { page: React.ComponentType }): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  return <Page key={id} />;
}

function LoadingSpinner(): React.JSX.Element {
  return (
    <div className="flex items-center justify-center h-64">
      <div className="w-8 h-8 border-2 border-stub-amber border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

export default function App(): React.JSX.Element {
  return (
    // Last resort, for errors outside a page (sign-in, the top bar, the providers). Pages have their own in AppShell.
    <ErrorBoundary fullPage>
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
              <Route path="/artist/:id" element={<FreshFor page={ArtistPage} />} />
              <Route path="/event/:id" element={<FreshFor page={EventPage} />} />
              <Route path="/venue/:id" element={<FreshFor page={VenuePage} />} />
              <Route path="/stub/:id" element={<ShowPage />} />
              <Route path="/user/:id" element={<UserProfilePage />} />
              {/* An invitation link. Open to signed-out visitors: it is how a friend arrives. */}
              <Route path="/invite/:id" element={<InvitePage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />

              {/* Protected — require sign-in */}
              <Route path="/create" element={<RequireAuth><CreateStubPage /></RequireAuth>} />
              <Route path="/stubs" element={<RequireAuth><ShowsPage /></RequireAuth>} />
              <Route path="/stubs/stats" element={<RequireAuth><StatsPage /></RequireAuth>} />
              <Route path="/stubs/people" element={<RequireAuth><PeoplePage /></RequireAuth>} />
              <Route path="/stubs/import" element={<RequireAuth><ImportPage /></RequireAuth>} />
              <Route path="/make" element={<RequireAuth><MakePage /></RequireAuth>} />
              <Route path="/make/wrapped" element={<RequireAuth><WrappedPage /></RequireAuth>} />
              <Route path="/make/playlists" element={<RequireAuth><PlaylistsPage /></RequireAuth>} />
              {/* The stats page used to live here. */}
              <Route path="/analytics" element={<Navigate to="/stubs/stats" replace />} />
              <Route path="/ask" element={<RequireAuth><AskStubPage /></RequireAuth>} />
              <Route path="/profile" element={<RequireAuth><ProfilePage /></RequireAuth>} />
              {/* The admin: for admins only; anyone else sees "Page not found". */}
              <Route path="/admin" element={<RequireAdmin><AdminHomePage /></RequireAdmin>} />
              <Route path="/admin/regions/new" element={<RequireAdmin><NewRegionPage /></RequireAdmin>} />
              <Route path="/admin/:regionId" element={<RequireAdmin><RegionHealthPage /></RequireAdmin>} />
              <Route path="/admin/:regionId/sources" element={<RequireAdmin><RegionSourcesPage /></RequireAdmin>} />
              <Route path="/admin/:regionId/sources/new" element={<RequireAdmin><SourceFormPage /></RequireAdmin>} />
              <Route path="/admin/:regionId/sources/:sourceId" element={<RequireAdmin><SourceFormPage /></RequireAdmin>} />
              <Route path="/admin/:regionId/sources/:sourceId/shows" element={<RequireAdmin><SourceShowsPage /></RequireAdmin>} />
              <Route path="/admin/:regionId/rooms" element={<RequireAdmin><RegionRoomsPage /></RequireAdmin>} />
              <Route path="/admin/:regionId/listings" element={<RequireAdmin><RegionListingsPage /></RequireAdmin>} />
              <Route path="/admin/:regionId/log" element={<RequireAdmin><RegionLogPage /></RequireAdmin>} />
              <Route path="/admin/:regionId/settings" element={<RequireAdmin><RegionSettingsPage /></RequireAdmin>} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
      </LocationProvider>
    </MyStubsProvider>
    </AuthProvider>
    </MotionConfig>
    </HelmetProvider>
    </ErrorBoundary>
  );
}
