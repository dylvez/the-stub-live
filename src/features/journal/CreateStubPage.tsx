import { useState, useEffect, useRef } from 'react';
import { Helmet } from 'react-helmet-async';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Timestamp } from 'firebase/firestore';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, MapPin, Calendar, Star, Zap, Users, Music,
  Camera, PenTool, Eye, ArrowLeft, ArrowRight, Check, Ticket, X, Image,
  ChevronUp, ChevronDown,
} from 'lucide-react';
import { BrandedSpinner } from '@/components/ui/BrandedSpinner';
import { doc, setDoc, getDoc, updateDoc, deleteField, Timestamp as FsTimestamp } from 'firebase/firestore';
import { Button, Card, Input } from '@/components/ui';
import { SearchResults } from '@/components/search';
import { useSearch } from '@/hooks/useSearch';
import { useAuth } from '@/contexts/AuthContext';
import { db } from '@/services/firebase/config';
import { uploadStubPhotos, deleteStubPhoto, MAX_PHOTOS, MAX_FILE_SIZE, ALLOWED_TYPES } from '@/services/firebase/storage';
import type { CompanionLink, StubPhoto } from '@/types';
import { searchSetlists } from '@/services/api/setlistfm';
import { enrichSetlistWithGenius } from '@/services/api/enrichSetlist';
import { isEventInFuture } from '@/utils/formatDate';
import type { EventData, ArtistData, VenueData } from '@/types';
import type { SetlistSong } from '@/types';
import { GENRE_LIST } from '@/utils/constants';
import { isIsoDay, noonUtc, toIsoDay } from './lib/dates';
import { formatLinks, parseLinks } from './lib/links';
import { linkedNamesMissing } from './lib/people';
import { featurePhoto, photosMissingAlt } from './lib/photos';
import { flatSongs, setsFromFlat } from './lib/setlist';

type Step = 'identify' | 'capture' | 'going' | 'setlist' | 'story' | 'publish';
type ResultCategory = 'events' | 'artists' | 'venues';

interface SelectedShow {
  event: EventData;
  artist: ArtistData | undefined;
  venue: VenueData | undefined;
}

interface PhotoItem {
  id: string;
  file: File;
  preview: string;
  caption: string;
  /** Description for screen readers. */
  alt: string;
}

type StepDef = { key: Step; label: string; icon: typeof Search };

const POST_EVENT_STEPS: StepDef[] = [
  { key: 'identify', label: 'The Show', icon: Search },
  { key: 'capture', label: 'Quick Capture', icon: Zap },
  { key: 'setlist', label: 'Setlist', icon: Music },
  { key: 'story', label: 'Your Story', icon: PenTool },
  { key: 'publish', label: 'Publish', icon: Eye },
];

const PRE_EVENT_STEPS: StepDef[] = [
  { key: 'identify', label: 'The Show', icon: Search },
  { key: 'going', label: "Going!", icon: Ticket },
  { key: 'publish', label: 'Publish', icon: Eye },
];

/** Persistent header showing the selected event on steps 2-5 */
function EventHeader({ show }: { show: SelectedShow }): React.JSX.Element {
  const eventDate = show.event.date.toDate();
  return (
    <div className="flex items-center gap-3 mb-5 pb-4 border-b border-stub-border">
      <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-stub-border">
        {show.artist?.images.primary ? (
          <img loading="lazy" decoding="async" src={show.artist.images.primary} alt="" className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-stub-amber/20 to-stub-coral/20 flex items-center justify-center">
            <span className="text-sm font-bold text-stub-amber/40">{(show.artist?.name ?? '?').charAt(0)}</span>
          </div>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-display font-bold text-sm text-stub-text truncate">
          {show.artist?.name ?? 'Unknown Artist'}
        </div>
        <div className="text-xs text-stub-muted flex items-center gap-1">
          <MapPin className="w-3 h-3" />
          <span className="truncate">{show.venue?.name ?? 'Unknown Venue'}</span>
        </div>
        <div className="text-xs font-mono text-stub-muted flex items-center gap-1 mt-0.5">
          <Calendar className="w-3 h-3" />
          {eventDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
        </div>
      </div>
    </div>
  );
}

export function CreateStubPage(): React.JSX.Element {
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState<Step>('identify');
  const [rating, setRating] = useState(0);
  const [vibes, setVibes] = useState({ energy: 0, crowd: 0, sound: 0, intimacy: 0 });
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  // New shows start private; the person chooses to share. Editing keeps the show's own setting.
  const [visibility, setVisibility] = useState<'public' | 'friends' | 'private'>('private');
  const [isPublishing, setIsPublishing] = useState(false);
  const [selectedHighlights, setSelectedHighlights] = useState<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Narrative (Step 4)
  const [narrative, setNarrative] = useState('');

  // Setlist (Step 3)
  interface SongItem extends SetlistSong {
    id: string;
  }
  const [songs, setSongs] = useState<SongItem[]>([]);
  const [setlistSource, setSetlistSource] = useState<'user' | 'setlistfm'>('user');
  const [setlistfmId, setSetlistfmId] = useState<string | undefined>(undefined);
  const [setlistImporting, setSetlistImporting] = useState(false);

  // Companions
  const [companionsText, setCompanionsText] = useState('');
  // Names already linked to real people. A save keeps them even if the text no longer does.
  const [companionLinks, setCompanionLinks] = useState<CompanionLink[]>([]);

  // Edit mode
  const [editId, setEditId] = useState<string | null>(null);
  const [editLoading, setEditLoading] = useState(false);
  const [existingPhotos, setExistingPhotos] = useState<StubPhoto[]>([]);
  const [photosToDelete, setPhotosToDelete] = useState<string[]>([]);
  const [existingShowDate, setExistingShowDate] = useState<string | undefined>(undefined);

  // More about the show
  const [genre, setGenre] = useState('');
  const [city, setCity] = useState('');
  const [region, setRegion] = useState('');
  const [linksText, setLinksText] = useState('');
  const [privateNotes, setPrivateNotes] = useState('');
  const [setlistUrl, setSetlistUrl] = useState<string | undefined>(undefined);
  // The performer as the setlist's source names them. Kept while the setlist is the same one.
  const [setlistArtist, setSetlistArtist] = useState<string | undefined>(undefined);
  const isEditMode = editId !== null;

  const { user } = useAuth();

  // Address parameters, from the "I was there" button on a show anywhere in the app
  const [searchParams] = useSearchParams();
  const location = useLocation();
  // The day at the venue, when the button knew it. Saved as the show's day as it is, so a
  // late show or a time zone can never move it.
  const [prefillDay, setPrefillDay] = useState<string | undefined>(undefined);
  // Where the venue is, when the button knew it: saved so the show appears on the stats map.
  const [prefillGeo, setPrefillGeo] = useState<{ lat: number; lng: number } | undefined>(undefined);

  // Search state — same hook as SearchPage
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<ResultCategory>('events');
  const { artists, venues, events, eventArtists, eventVenues, isSearching } = useSearch(query);
  const [selectedShow, setSelectedShow] = useState<SelectedShow | null>(null);
  const [manualEntry, setManualEntry] = useState(false);
  const [manualArtist, setManualArtist] = useState('');
  const [manualVenue, setManualVenue] = useState('');
  const [manualDate, setManualDate] = useState('');
  const [manualSelectedArtist, setManualSelectedArtist] = useState<ArtistData | null>(null);
  const [manualSelectedVenue, setManualSelectedVenue] = useState<VenueData | null>(null);
  const [showArtistSuggestions, setShowArtistSuggestions] = useState(false);
  const [showVenueSuggestions, setShowVenueSuggestions] = useState(false);
  const { artists: artistSuggestions } = useSearch(manualEntry && manualArtist.length >= 2 && !manualSelectedArtist ? manualArtist : '');
  const { venues: venueSuggestions } = useSearch(manualEntry && manualVenue.length >= 2 && !manualSelectedVenue ? manualVenue : '');

  // Time-aware mode: pre-event shows streamlined flow, post-event shows full capture
  const isPreEvent = selectedShow ? isEventInFuture(selectedShow.event.date) : false;
  const STEPS = isPreEvent ? PRE_EVENT_STEPS : POST_EVENT_STEPS;

  // Fill in what the "I was there" button knew: the show, its place and genre, and its setlist
  useEffect(() => {
    const artistName = searchParams.get('artist');
    const venueName = searchParams.get('venue');
    const day = searchParams.get('day');
    const dateStr = searchParams.get('date');
    const artistImage = searchParams.get('artistImage');
    const eventId = searchParams.get('eventId');
    const artistId = searchParams.get('artistId') ?? '';
    const venueId = searchParams.get('venueId') ?? '';

    if (artistName || venueName) {
      let parsedDate = new Date();
      if (day && isIsoDay(day)) {
        parsedDate = noonUtc(day);
        setPrefillDay(day);
      } else if (dateStr) {
        const ddmmyyyy = dateStr.match(/^(\d{2})-(\d{2})-(\d{4})$/);
        if (ddmmyyyy) {
          parsedDate = new Date(`${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}`);
        } else {
          const d = new Date(dateStr);
          if (!isNaN(d.getTime())) parsedDate = d;
        }
      }

      const fakeEvent: EventData = {
        id: eventId ?? `manual-${Date.now()}`,
        artistIds: artistId ? [artistId] : [],
        venueId,
        date: Timestamp.fromDate(parsedDate),
        status: 'scheduled',
        source: 'ticketmaster',
        externalIds: {},
        lastUpdated: Timestamp.now(),
      };
      const fakeArtist: ArtistData | undefined = artistName ? {
        id: artistId,
        name: artistName,
        sortName: artistName,
        genres: [],
        tags: [],
        images: { primary: artistImage ?? '', gallery: [] },
        externalIds: {},
      } : undefined;
      const fakeVenue: VenueData | undefined = venueName ? {
        id: venueId,
        name: venueName,
        address: '',
        city: '',
        state: '',
        lat: 0,
        lng: 0,
        capacity: 0,
        venueType: 'club',
        images: { primary: '', gallery: [] },
        externalIds: {},
        accessibility: { wheelchairAccessible: false, assistiveListening: false },
        stats: { totalShowsTracked: 0, topArtists: [], genreBreakdown: [] },
        lastUpdated: Timestamp.now(),
      } : undefined;

      setSelectedShow({ event: fakeEvent, artist: fakeArtist, venue: fakeVenue });

      const city = searchParams.get('city');
      const state = searchParams.get('state');
      const genre = searchParams.get('genre');
      if (city) setCity(city);
      if (state) setRegion(state);
      if (genre) setGenre(genre);
      const lat = Number(searchParams.get('lat'));
      const lng = Number(searchParams.get('lng'));
      if (searchParams.has('lat') && searchParams.has('lng') && Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
        setPrefillGeo({ lat, lng });
      }

      // A setlist the screen already had (from setlist.fm) comes along, ready to check.
      const carried = (location.state as { setlist?: { id?: string; url?: string; songs?: SetlistSong[] } } | null)?.setlist;
      if (carried?.songs && carried.songs.length > 0) {
        setSongs(carried.songs.map((song, i) => ({
          id: `carried-${i}`,
          title: song.title,
          encore: !!song.encore,
          isCover: !!song.isCover,
          ...(song.notes ? { notes: song.notes } : {}),
          ...(song.originalArtist ? { originalArtist: song.originalArtist } : {}),
        })));
        setSetlistSource('setlistfm');
        if (carried.id) setSetlistfmId(carried.id);
        if (carried.url) setSetlistUrl(carried.url);
      }
    }
  }, [searchParams, location.state]);

  // Edit mode — fetch existing stub and pre-populate form
  useEffect(() => {
    const eid = searchParams.get('editId');
    if (!eid || !user) return;

    setEditId(eid);
    setEditLoading(true);

    getDoc(doc(db, 'stubs', eid)).then((snap) => {
      if (!snap.exists()) { setEditLoading(false); return; }
      const data = snap.data();
      if (data.userId !== user.uid) { setEditLoading(false); return; }

      // Pre-populate form state
      if (data.rating) setRating(data.rating);
      if (data.vibeRating) setVibes(data.vibeRating);
      if (data.highlights) setSelectedHighlights(new Set(data.highlights));
      if (data.companions) setCompanionsText(data.companions.join(', '));
      if (Array.isArray(data.companionLinks)) setCompanionLinks(data.companionLinks);
      if (data.narrative?.body) setNarrative(data.narrative.body);
      if (data.visibility) setVisibility(data.visibility);
      if (data.photos?.length > 0) setExistingPhotos(data.photos);
      if (data.showDate) setExistingShowDate(data.showDate);
      if (data.genre) setGenre(data.genre);
      if (data.city) setCity(data.city);
      if (data.state) setRegion(data.state);
      if (data.links) setLinksText(formatLinks(data.links));
      if (data.privateNotes) setPrivateNotes(data.privateNotes);

      // Read the setlist through flatSongs, which understands both the sets form and the older
      // flat list, and keeps each song's notes, cover credit and Genius link.
      const loadedSongs = flatSongs(data.setlist);
      if (loadedSongs.length > 0) {
        setSongs(loadedSongs.map((s: SetlistSong, i: number) => ({ ...s, id: `edit-${i}` })));
        if (data.setlist.source) setSetlistSource(data.setlist.source);
        if (data.setlist.setlistfmId) setSetlistfmId(data.setlist.setlistfmId);
        if (data.setlist.url) setSetlistUrl(data.setlist.url);
        if (data.setlist.artist) setSetlistArtist(data.setlist.artist);
      }

      // Reconstruct selectedShow from stub data
      const stubDate = data.date?.toDate ? data.date.toDate() : new Date(data.date);
      const fakeEvent: EventData = {
        id: data.eventId ?? `edit-${eid}`,
        artistIds: data.artistIds ?? [],
        venueId: data.venueId ?? '',
        date: Timestamp.fromDate(stubDate),
        status: 'scheduled',
        source: 'manual',
        externalIds: {},
        lastUpdated: Timestamp.now(),
      };
      const fakeArtist: ArtistData | undefined = data.artistName ? {
        id: data.artistIds?.[0] ?? '',
        name: data.artistName,
        sortName: data.artistName,
        genres: [],
        tags: [],
        images: { primary: data.artistImage ?? '', gallery: [] },
        externalIds: {},
      } : undefined;
      const fakeVenue: VenueData | undefined = data.venueName ? {
        id: data.venueId ?? '',
        name: data.venueName,
        address: '', city: '', state: '', lat: 0, lng: 0,
        venueType: 'club',
        images: { primary: '', gallery: [] },
        externalIds: {},
        accessibility: { wheelchairAccessible: false, assistiveListening: false },
        stats: { totalShowsTracked: 0, topArtists: [], genreBreakdown: [] },
        lastUpdated: Timestamp.now(),
      } : undefined;

      setSelectedShow({ event: fakeEvent, artist: fakeArtist, venue: fakeVenue });

      // Skip identify step — go to capture (post-event) or going (pre-event)
      const isPast = stubDate <= new Date();
      setCurrentStep(isPast ? 'capture' : 'going');
      setEditLoading(false);
    }).catch(() => setEditLoading(false));
  }, [searchParams, user]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup photo preview URLs on unmount
  useEffect(() => {
    return () => {
      photos.forEach((p) => URL.revokeObjectURL(p.preview));
    };
  }, [photos]);

  function selectEvent(event: EventData, artist?: ArtistData, venue?: VenueData): void {
    setSelectedShow({
      event,
      artist: artist ?? eventArtists.get(event.artistIds[0]),
      venue: venue ?? eventVenues.get(event.venueId),
    });
  }

  function confirmManualEntry(): void {
    if (!manualArtist.trim() || !manualDate) return;
    const parsedDate = new Date(manualDate + 'T20:00:00');

    const artist: ArtistData = manualSelectedArtist ?? {
      id: `manual-artist-${Date.now()}`,
      name: manualArtist.trim(),
      sortName: manualArtist.trim(),
      genres: [],
      tags: [],
      images: { primary: '', gallery: [] },
      externalIds: {},
    };

    const venue: VenueData | undefined = manualSelectedVenue ?? (manualVenue.trim() ? {
      id: `manual-venue-${Date.now()}`,
      name: manualVenue.trim(),
      address: '', city: '', state: '', lat: 0, lng: 0,
      venueType: 'other',
      images: { primary: '', gallery: [] },
      externalIds: {},
      accessibility: { wheelchairAccessible: false, assistiveListening: false },
      stats: { totalShowsTracked: 0, topArtists: [], genreBreakdown: [] },
      lastUpdated: Timestamp.now(),
    } : undefined);

    const fakeEvent: EventData = {
      id: `manual-${Date.now()}`,
      artistIds: [artist.id],
      venueId: venue?.id ?? '',
      date: Timestamp.fromDate(parsedDate),
      status: 'scheduled',
      source: 'manual',
      externalIds: {},
      lastUpdated: Timestamp.now(),
    };

    setSelectedShow({ event: fakeEvent, artist, venue });
    setManualEntry(false);
  }

  function toggleHighlight(h: string): void {
    setSelectedHighlights((prev) => {
      const next = new Set(prev);
      if (next.has(h)) next.delete(h);
      else next.add(h);
      return next;
    });
  }

  async function handlePublish(): Promise<void> {
    if (!selectedShow || isPublishing || !user) return;
    setIsPublishing(true);

    try {
      const stubId = isEditMode ? editId : `stub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const now = FsTimestamp.now();

      // 1. Upload NEW photos to Cloud Storage (post-event only)
      const { photos: uploadedPhotos, failedCount } = !isPreEvent && photos.length > 0
        ? await uploadStubPhotos(user.uid, stubId, photos.map((p) => ({ file: p.file, caption: p.caption, alt: p.alt })))
        : { photos: [], failedCount: 0 };

      if (failedCount > 0) {
        console.warn(`${failedCount} photo(s) failed to upload.`);
      }

      // In edit mode: delete removed photos from Cloud Storage
      if (isEditMode && photosToDelete.length > 0) {
        await Promise.all(photosToDelete.map((ref) => deleteStubPhoto(ref)));
      }

      // Merge existing photos (minus deleted) with newly uploaded
      const keptPhotos = existingPhotos.filter((p) => !p.storageRef || !photosToDelete.includes(p.storageRef));
      const allPhotos = [...keptPhotos, ...uploadedPhotos];

      // 2. Build the setlist as sets. Each song keeps its notes, cover credit and Genius link.
      const sets = setsFromFlat(songs
        .filter((s) => s.title.trim().length > 0)
        .map((s) => ({
          title: s.title.trim(),
          encore: s.encore,
          isCover: s.isCover,
          ...(s.notes ? { notes: s.notes } : {}),
          ...(s.originalArtist ? { originalArtist: s.originalArtist } : {}),
          ...(s.tape ? { tape: true } : {}),
          ...(s.geniusId != null ? { geniusId: s.geniusId } : {}),
          ...(s.geniusSongDescription ? { geniusSongDescription: s.geniusSongDescription } : {}),
          ...(s.geniusUrl ? { geniusUrl: s.geniusUrl } : {}),
        })));
      const setlist = sets.length > 0
        ? {
            sets,
            source: setlistSource,
            ...(setlistfmId ? { setlistfmId } : {}),
            ...(setlistUrl ? { url: setlistUrl } : {}),
            ...(setlistArtist ? { artist: setlistArtist } : {}),
          }
        : undefined;

      // 3. Build narrative if anything was written
      const narrativeData = narrative.trim()
        ? { body: narrative.trim(), aiPromptResponses: [] }
        : undefined;

      const { links } = parseLinks(linksText);
      const typedCompanions = companionsText.split(',').map((c) => c.trim()).filter(Boolean);
      const companions = [...typedCompanions, ...linkedNamesMissing(typedCompanions, companionLinks)];

      // 4. The fields this form can change. When editing, a field that was emptied is removed
      // from the stub; on a new stub it is simply left out.
      const optional = (value: unknown): unknown => (value === undefined && isEditMode ? deleteField() : value);
      const withoutEmpty = (data: Record<string, unknown>): Record<string, unknown> =>
        Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));

      const details = {
        genre: optional(genre.trim() || undefined),
        city: optional(city.trim() || undefined),
        state: optional(region.trim().toUpperCase() || undefined),
        links: optional(links.length > 0 ? links : undefined),
        privateNotes: optional(privateNotes.trim() || undefined),
      };

      const editable = isPreEvent
        ? {
            status: 'going' as const,
            visibility,
            companions,
            photos: allPhotos,
            photoCount: allPhotos.length,
            highlights: [],
            ...details,
            updatedAt: now,
          }
        : {
            status: 'attended' as const,
            visibility,
            rating,
            vibeRating: vibes,
            highlights: Array.from(selectedHighlights),
            companions,
            photos: allPhotos,
            photoCount: allPhotos.length,
            setlist: optional(setlist),
            narrative: optional(narrativeData),
            ...details,
            updatedAt: now,
          };

      if (isEditMode) {
        // updateDoc replaces each named field whole (so an old flat song list does not linger
        // beside the new sets) and leaves reactions, comments and everything else alone.
        await updateDoc(doc(db, 'stubs', stubId), withoutEmpty({
          ...editable,
          ...(existingShowDate ? {} : { showDate: toIsoDay(selectedShow.event.date.toDate()) }),
        }));
      } else {
        await setDoc(doc(db, 'stubs', stubId), withoutEmpty({
          id: stubId,
          userId: user.uid,
          eventId: selectedShow.event.id,
          artistIds: selectedShow.artist?.id ? [selectedShow.artist.id] : [],
          artistName: selectedShow.artist?.name ?? 'Unknown Artist',
          venueId: selectedShow.venue?.id ?? '',
          venueName: selectedShow.venue?.name ?? 'Unknown Venue',
          artistImage: selectedShow.artist?.images.primary ?? '',
          date: selectedShow.event.date,
          showDate: prefillDay ?? toIsoDay(selectedShow.event.date.toDate()),
          ...(prefillGeo ? { geo: prefillGeo } : {}),
          reactions: [],
          comments: [],
          shares: 0,
          createdAt: now,
          publishedAt: now,
          ...editable,
        }));
      }

      // Fire-and-forget: enrich setlist songs with Genius metadata
      if (setlist && selectedShow?.artist?.name) {
        enrichSetlistWithGenius(stubId, sets, selectedShow.artist.name).catch(() => {});
      }

      navigate(`/stub/${stubId}`, { state: { justPublished: true } });
    } catch (err) {
      console.error('Failed to publish stub:', err);
      setIsPublishing(false);
    }
  }

  function handlePhotoSelect(e: React.ChangeEvent<HTMLInputElement>): void {
    const files = e.target.files;
    if (!files) return;

    const remaining = MAX_PHOTOS - photos.length - existingPhotos.length;
    const accepted: PhotoItem[] = [];

    for (const file of Array.from(files)) {
      if (accepted.length >= remaining) break;
      if (!(ALLOWED_TYPES as readonly string[]).includes(file.type)) continue;
      if (file.size > MAX_FILE_SIZE) continue;
      accepted.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        preview: URL.createObjectURL(file),
        caption: '',
        alt: '',
      });
    }

    if (accepted.length > 0) {
      setPhotos((prev) => [...prev, ...accepted]);
    }

    // Reset input so the same file can be re-selected
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function removePhoto(id: string): void {
    setPhotos((prev) => {
      const photo = prev.find((p) => p.id === id);
      if (photo) URL.revokeObjectURL(photo.preview);
      return prev.filter((p) => p.id !== id);
    });
  }

  function addSong(): void {
    setSongs((prev) => [
      ...prev,
      { id: `song-${Date.now()}`, title: '', encore: false, isCover: false },
    ]);
  }

  function removeSong(id: string): void {
    setSongs((prev) => prev.filter((s) => s.id !== id));
  }

  function updateSong(id: string, patch: Partial<SongItem>): void {
    setSongs((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function moveSong(id: string, direction: 'up' | 'down'): void {
    setSongs((prev) => {
      const idx = prev.findIndex((s) => s.id === id);
      if (idx < 0) return prev;
      const next = [...prev];
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= next.length) return prev;
      [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
      return next;
    });
  }

  async function handleSetlistImport(): Promise<void> {
    if (!selectedShow?.artist?.name || setlistImporting) return;
    setSetlistImporting(true);

    try {
      const results = await searchSetlists(selectedShow.artist.name, 20);
      if (results.length === 0) {
        setSetlistImporting(false);
        return;
      }

      // Try to match by date — setlist.fm uses DD-MM-YYYY
      const eventDate = selectedShow.event.date.toDate();
      const dd = String(eventDate.getDate()).padStart(2, '0');
      const mm = String(eventDate.getMonth() + 1).padStart(2, '0');
      const yyyy = eventDate.getFullYear();
      const targetDate = `${dd}-${mm}-${yyyy}`;

      const matched = results.find((r) => r.date === targetDate) ?? results[0];

      setSongs(
        matched.songs.map((s, i) => ({
          id: `sfm-${i}-${Date.now()}`,
          title: s.title,
          encore: s.encore,
          isCover: s.isCover,
          notes: s.notes,
          originalArtist: s.originalArtist,
        }))
      );
      setSetlistSource('setlistfm');
      setSetlistfmId(matched.id);
      setSetlistUrl(matched.url);
      setSetlistArtist(undefined);
    } catch (err) {
      console.error('Setlist import failed:', err);
    } finally {
      setSetlistImporting(false);
    }
  }

  const stepIndex = STEPS.findIndex((s) => s.key === currentStep);

  // A show cannot be made public while any of its photos has no description.
  const undescribedPhotos = photosMissingAlt(existingPhotos).length + photos.filter((p) => !p.alt.trim()).length;
  const publicBlocked = visibility === 'public' && undescribedPhotos > 0;

  function nextStep(): void {
    if (stepIndex < STEPS.length - 1) {
      setCurrentStep(STEPS[stepIndex + 1].key);
    }
  }

  function prevStep(): void {
    // In edit mode, don't go back to identify step
    const minStep = isEditMode ? 1 : 0;
    if (stepIndex > minStep) {
      setCurrentStep(STEPS[stepIndex - 1].key);
    } else {
      navigate(-1);
    }
  }

  if (editLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <BrandedSpinner size={32} />
      </div>
    );
  }

  return (
    <div className="px-4 py-4 max-w-lg mx-auto overflow-x-clip">
      <Helmet><title>Add a show — The Stub Live</title></Helmet>
      <h1 className="font-display text-2xl font-extrabold uppercase text-stub-text mb-4">
        {isEditMode ? 'Edit this show' : 'Add a show'}
      </h1>

      {/* Progress */}
      <ol aria-label="Steps" className="flex items-start gap-1 mb-6">
        {STEPS.map((step, i) => {
          const Icon = step.icon;
          const isActive = i === stepIndex;
          const isDone = i < stepIndex;
          return (
            <li key={step.key} aria-current={isActive ? 'step' : undefined} className="flex-1 flex flex-col items-center gap-1 text-center">
              <div
                aria-hidden="true"
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors
                  ${isDone ? 'bg-stub-amber text-stub-bg' : isActive ? 'bg-stub-amber/20 text-stub-amber border-2 border-stub-amber' : 'bg-stub-surface text-stub-muted border border-stub-border-light'}`}
              >
                {isDone ? <Check className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
              </div>
              <span className={`text-xs ${isActive ? 'text-stub-amber font-semibold' : 'text-stub-muted'}`}>
                {step.label}
                {isDone && <span className="sr-only"> (done)</span>}
              </span>
            </li>
          );
        })}
      </ol>

      {/* Event header — visible on steps 2-5 when a show is selected */}
      {selectedShow && currentStep !== 'identify' && (
        <EventHeader show={selectedShow} />
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={currentStep}
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          transition={{ duration: 0.2 }}
        >
          {/* Step 1: Identify the Show */}
          {currentStep === 'identify' && (
            <div>
              <h2 className="font-display font-bold text-stub-text text-xl mb-1">What show was it?</h2>
              <p className="text-sm text-stub-muted mb-4">Search for the artist, venue, or event.</p>

              <Input
                icon="search"
                aria-label="Search for the artist, venue or event"
                placeholder="Search artist, venue, or event..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="mb-3"
              />

              {/* Selected show card */}
              {selectedShow && (
                <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
                  <Card glow="amber" className="mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-14 h-14 rounded-lg overflow-hidden shrink-0 bg-stub-border">
                        {selectedShow.artist?.images.primary && (
                          <img src={selectedShow.artist.images.primary} alt="" className="w-full h-full object-cover" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-display font-bold text-sm text-stub-text truncate">
                          {selectedShow.artist?.name ?? 'Unknown Artist'}
                        </div>
                        <div className="text-xs text-stub-muted flex items-center gap-1 mt-0.5">
                          <MapPin className="w-3 h-3" />
                          {selectedShow.venue?.name ?? 'Unknown Venue'}
                        </div>
                        <div className="text-xs font-mono text-stub-muted mt-0.5">
                          {selectedShow.event.date.toDate().toLocaleDateString('en-US', {
                            weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
                          })}
                        </div>
                      </div>
                      <button
                        onClick={() => setSelectedShow(null)}
                        className="text-xs text-stub-muted hover:text-stub-text"
                      >
                        Change
                      </button>
                    </div>
                  </Card>
                </motion.div>
              )}

              {/* Search results */}
              {!selectedShow && (
                <>
                  {query.length >= 2 ? (
                    <SearchResults
                      artists={artists}
                      venues={venues}
                      events={events}
                      eventArtists={eventArtists}
                      eventVenues={eventVenues}
                      isSearching={isSearching}
                      query={query}
                      activeCategory={activeCategory}
                      onCategoryChange={setActiveCategory}
                      onArtistClick={(artist) => {
                        setQuery(artist.name);
                        setActiveCategory('events');
                      }}
                      onVenueClick={(venue) => {
                        setQuery(venue.name);
                        setActiveCategory('events');
                      }}
                      onEventClick={selectEvent}
                      compact
                    />
                  ) : (
                    <div className="text-center py-4 text-stub-muted text-sm">
                      <Ticket className="w-8 h-8 mx-auto mb-2 text-stub-border-light" />
                      <p>Search for a show to get started</p>
                    </div>
                  )}
                </>
              )}

              {/* Manual entry form */}
              {manualEntry ? (
                <div className="mt-4">
                  <Card>
                    <h3 className="font-display font-bold text-stub-text text-sm mb-3">Enter Show Details</h3>
                    <div className="space-y-3">
                      <div className="relative">
                        <label htmlFor="manual-artist" className="text-xs text-stub-muted uppercase tracking-wider block mb-1">Artist (needed)</label>
                        <input
                          id="manual-artist"
                          type="text"
                          value={manualArtist}
                          onChange={(e) => {
                            setManualArtist(e.target.value);
                            setManualSelectedArtist(null);
                            setShowArtistSuggestions(true);
                          }}
                          onFocus={() => setShowArtistSuggestions(true)}
                          onBlur={() => setTimeout(() => setShowArtistSuggestions(false), 200)}
                          placeholder="Who did you see?"
                          className="w-full bg-stub-bg border border-stub-border rounded-lg px-3 py-2 text-sm text-stub-text
                            placeholder:text-stub-muted/50 focus:outline-none focus:border-stub-amber/50 transition-colors"
                          autoFocus
                        />
                        {showArtistSuggestions && artistSuggestions.length > 0 && !manualSelectedArtist && (
                          <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-stub-surface border border-stub-border rounded-lg shadow-xl max-h-40 overflow-y-auto">
                            {artistSuggestions.slice(0, 5).map((a) => (
                              <button
                                key={a.id}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  setManualArtist(a.name);
                                  setManualSelectedArtist(a);
                                  setShowArtistSuggestions(false);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm text-stub-text hover:bg-stub-bg transition-colors"
                              >
                                <div className="w-7 h-7 rounded-md overflow-hidden shrink-0 bg-stub-border">
                                  {a.images.primary ? (
                                    <img loading="lazy" decoding="async" src={a.images.primary} alt="" className="w-full h-full object-cover" />
                                  ) : (
                                    <div className="w-full h-full bg-gradient-to-br from-stub-amber/20 to-stub-coral/20" />
                                  )}
                                </div>
                                <div className="truncate">{a.name}</div>
                                {a.genres.length > 0 && (
                                  <span className="text-xs text-stub-muted ml-auto shrink-0">{a.genres[0]}</span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="relative">
                        <label htmlFor="manual-venue" className="text-xs text-stub-muted uppercase tracking-wider block mb-1">Venue</label>
                        <input
                          id="manual-venue"
                          type="text"
                          value={manualVenue}
                          onChange={(e) => {
                            setManualVenue(e.target.value);
                            setManualSelectedVenue(null);
                            setShowVenueSuggestions(true);
                          }}
                          onFocus={() => setShowVenueSuggestions(true)}
                          onBlur={() => setTimeout(() => setShowVenueSuggestions(false), 200)}
                          placeholder="Where was the show?"
                          className="w-full bg-stub-bg border border-stub-border rounded-lg px-3 py-2 text-sm text-stub-text
                            placeholder:text-stub-muted/50 focus:outline-none focus:border-stub-amber/50 transition-colors"
                        />
                        {showVenueSuggestions && venueSuggestions.length > 0 && !manualSelectedVenue && (
                          <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-stub-surface border border-stub-border rounded-lg shadow-xl max-h-40 overflow-y-auto">
                            {venueSuggestions.slice(0, 5).map((v) => (
                              <button
                                key={v.id}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  setManualVenue(v.name);
                                  setManualSelectedVenue(v);
                                  setShowVenueSuggestions(false);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm text-stub-text hover:bg-stub-bg transition-colors"
                              >
                                <MapPin className="w-4 h-4 text-stub-muted shrink-0" />
                                <div className="truncate">{v.name}</div>
                                <span className="text-xs text-stub-muted ml-auto shrink-0">{v.city}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div>
                        <label htmlFor="manual-date" className="text-xs text-stub-muted uppercase tracking-wider block mb-1">Date (needed)</label>
                        <input
                          id="manual-date"
                          type="date"
                          value={manualDate}
                          onChange={(e) => setManualDate(e.target.value)}
                          className="w-full bg-stub-bg border border-stub-border rounded-lg px-3 py-2 text-sm text-stub-text
                            focus:outline-none focus:border-stub-amber/50 transition-colors
                            "
                        />
                      </div>
                      <div className="flex gap-2 pt-1">
                        <button
                          onClick={() => setManualEntry(false)}
                          className="flex-1 px-3 py-2 rounded-lg border border-stub-border text-sm text-stub-muted hover:text-stub-text transition-colors"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={confirmManualEntry}
                          disabled={!manualArtist.trim() || !manualDate}
                          className="flex-1 px-3 py-2 rounded-lg bg-stub-amber text-stub-bg text-sm font-semibold
                            hover:bg-stub-amber-dim transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Continue
                        </button>
                      </div>
                    </div>
                  </Card>
                </div>
              ) : !selectedShow && (
                <div className="mt-4 space-y-2">
                  <button
                    type="button"
                    onClick={() => setManualEntry(true)}
                    className="flex w-full items-center gap-3 rounded-xl border border-stub-border-light bg-stub-surface p-4 text-left hover:bg-stub-surface-hover"
                  >
                    <span className="w-12 h-12 rounded-lg bg-stub-surface-hover flex items-center justify-center text-stub-muted" aria-hidden="true">
                      <Calendar className="w-5 h-5" />
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-stub-text">Enter details manually</span>
                      <span className="block text-xs text-stub-muted">Artist, venue, and date</span>
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Step 2: Quick Capture */}
          {currentStep === 'capture' && (
            <div>
              <h2 className="font-display font-bold text-stub-text text-xl mb-1">How was it?</h2>
              <p className="text-sm text-stub-muted mb-6">Rate the show and capture the vibe.</p>

              <div className="text-center mb-6">
                <p id="rating-label" className="text-xs text-stub-muted uppercase tracking-wider mb-2">Overall rating</p>
                <div role="group" aria-labelledby="rating-label" className="flex justify-center gap-1">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <button
                      key={i}
                      type="button"
                      aria-label={`${i} ${i === 1 ? 'star' : 'stars'}`}
                      aria-pressed={rating === i}
                      onClick={() => setRating(rating === i ? 0 : i)}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-full"
                    >
                      <Star
                        aria-hidden="true"
                        className={`w-8 h-8 transition-colors ${i <= rating ? 'fill-stub-amber text-stub-amber' : 'text-stub-border-light'}`}
                      />
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-sm text-stub-muted" aria-live="polite">
                  {rating > 0 ? `${rating} out of 5. Press the same star again to clear.` : 'Not rated'}
                </p>
              </div>

              <div className="space-y-4 mb-6">
                {(['energy', 'crowd', 'sound', 'intimacy'] as const).map((key) => (
                  <div key={key} role="group" aria-labelledby={`vibe-${key}`}>
                    <div className="flex justify-between items-center mb-1">
                      <span id={`vibe-${key}`} className="text-sm text-stub-text capitalize">{key}</span>
                      <span className="text-xs font-mono text-stub-muted">{vibes[key]} out of 5</span>
                    </div>
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <button
                          key={i}
                          type="button"
                          aria-label={`${i} out of 5`}
                          aria-pressed={vibes[key] === i}
                          onClick={() => setVibes((v) => ({ ...v, [key]: v[key] === i ? 0 : i }))}
                          className="flex h-8 flex-1 items-center"
                        >
                          <span
                            aria-hidden="true"
                            className={`block h-3 w-full rounded-full border transition-colors
                              ${i <= vibes[key] ? 'bg-stub-amber border-stub-amber' : 'bg-stub-surface border-stub-border-light'}`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mb-6" role="group" aria-labelledby="highlights-label">
                <p id="highlights-label" className="text-sm text-stub-text mb-2">Highlight moments</p>
                <div className="flex flex-wrap gap-2">
                  {['Incredible solo', 'Crowd energy', 'Surprise song', 'Sound was perfect', 'Emotional moment', 'Pit went off'].map((h) => (
                    <button
                      key={h}
                      type="button"
                      aria-pressed={selectedHighlights.has(h)}
                      onClick={() => toggleHighlight(h)}
                      className={`min-h-9 px-3 text-sm rounded-full border transition-colors
                        ${selectedHighlights.has(h)
                          ? 'bg-stub-amber/20 border-stub-amber text-stub-amber'
                          : 'bg-stub-surface border-stub-border-light text-stub-muted hover:text-stub-text'
                        }`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>

              {/* Photo upload */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm text-stub-text flex items-center gap-1.5">
                    <Camera className="w-4 h-4" /> Photos from the show
                  </p>
                  <span className="text-xs font-mono text-stub-muted">
                    {existingPhotos.length + photos.length}/{MAX_PHOTOS}
                  </span>
                </div>

                <p className="mb-3 text-sm text-stub-muted">
                  Describe each photo in a few words for people who cannot see it. A show can only be
                  made public once every photo has a description.
                </p>

                {/* Existing photos (edit mode) */}
                {existingPhotos.length > 1 && (
                  <label className="mb-3 flex min-h-11 cursor-pointer items-center gap-2 text-sm text-stub-text">
                    <input
                      type="radio"
                      name="card-photo"
                      checked={!existingPhotos.some((p) => p.featured)}
                      onChange={() => setExistingPhotos((prev) => featurePhoto(prev, null))}
                      className="h-5 w-5 shrink-0 accent-[var(--color-stub-amber)]"
                    />
                    Show the first photo on the card
                  </label>
                )}
                {existingPhotos.length > 0 && (
                  <ul className="space-y-3 mb-3">
                    {existingPhotos.map((photo, i) => {
                      const key = photo.storageRef ?? photo.url;
                      return (
                        <li key={key} className="flex gap-3 items-start">
                          <img src={photo.thumbUrl ?? photo.url} alt="" loading="lazy" decoding="async" className="w-20 h-20 rounded-lg object-cover bg-stub-border flex-shrink-0" />
                          <div className="flex-1 min-w-0">
                            <label htmlFor={`existing-alt-${i}`} className="block text-xs text-stub-muted mb-1">Description of saved photo {i + 1}</label>
                            <input
                              id={`existing-alt-${i}`}
                              type="text"
                              value={photo.alt ?? ''}
                              onChange={(e) => setExistingPhotos((prev) => prev.map((p) => (p === photo ? { ...p, alt: e.target.value } : p)))}
                              placeholder="What the photo shows"
                              className="w-full min-h-11 bg-stub-surface border rounded-lg px-3 text-base text-stub-text placeholder:text-stub-muted"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                // The thumbnail is a file of its own and goes too.
                                const files = [photo.storageRef, photo.thumbRef].filter((f): f is string => !!f);
                                if (files.length > 0) setPhotosToDelete((prev) => [...prev, ...files]);
                                setExistingPhotos((prev) => prev.filter((p) => p !== photo));
                              }}
                              className="mt-1 inline-flex min-h-9 items-center text-sm text-stub-coral underline underline-offset-4"
                            >
                              Remove<span className="sr-only"> saved photo {i + 1}</span>
                            </button>
                            {existingPhotos.length > 1 && (
                              <label className="ml-4 inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm text-stub-text">
                                <input
                                  type="radio"
                                  name="card-photo"
                                  checked={!!photo.featured}
                                  onChange={() => setExistingPhotos((prev) => featurePhoto(prev, photo.url))}
                                  className="h-5 w-5 shrink-0 accent-[var(--color-stub-amber)]"
                                />
                                Show on the card<span className="sr-only">: saved photo {i + 1}</span>
                              </label>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* New photos */}
                {photos.length > 0 && (
                  <ul className="space-y-3 mb-3">
                    {photos.map((photo, i) => (
                      <li key={photo.id} className="flex gap-3 items-start">
                        <img src={photo.preview} alt="" className="w-20 h-20 rounded-lg object-cover bg-stub-border flex-shrink-0" />
                        <div className="flex-1 min-w-0 space-y-2">
                          <div>
                            <label htmlFor={`alt-${photo.id}`} className="block text-xs text-stub-muted mb-1">Description of new photo {i + 1}</label>
                            <input
                              id={`alt-${photo.id}`}
                              type="text"
                              value={photo.alt}
                              onChange={(e) => setPhotos((prev) => prev.map((p) => (p.id === photo.id ? { ...p, alt: e.target.value } : p)))}
                              placeholder="What the photo shows"
                              className="w-full min-h-11 bg-stub-surface border rounded-lg px-3 text-base text-stub-text placeholder:text-stub-muted"
                            />
                          </div>
                          <div>
                            <label htmlFor={`caption-${photo.id}`} className="block text-xs text-stub-muted mb-1">Caption (optional)</label>
                            <input
                              id={`caption-${photo.id}`}
                              type="text"
                              value={photo.caption}
                              onChange={(e) => setPhotos((prev) => prev.map((p) => (p.id === photo.id ? { ...p, caption: e.target.value } : p)))}
                              className="w-full min-h-11 bg-stub-surface border rounded-lg px-3 text-base text-stub-text"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => removePhoto(photo.id)}
                            className="inline-flex min-h-9 items-center text-sm text-stub-coral underline underline-offset-4"
                          >
                            Remove<span className="sr-only"> new photo {i + 1}</span>
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ALLOWED_TYPES.join(',')}
                  multiple
                  onChange={handlePhotoSelect}
                  className="hidden"
                  tabIndex={-1}
                  aria-hidden="true"
                />
                {(existingPhotos.length + photos.length) < MAX_PHOTOS && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full p-4 border-2 border-dashed border-stub-border-light rounded-xl text-center
                      hover:bg-stub-surface-hover transition-colors"
                  >
                    <Image className="w-6 h-6 mx-auto mb-1.5 text-stub-muted" aria-hidden="true" />
                    <span className="block text-sm text-stub-text">
                      {photos.length > 0 ? 'Add more photos' : 'Add photos'}
                    </span>
                    <span className="block text-xs text-stub-muted mt-0.5">
                      JPEG, PNG or WebP. 10 MB each at most.
                    </span>
                  </button>
                )}
              </div>

              <div className="mt-4">
                <p className="text-sm text-stub-text mb-2 flex items-center gap-1.5">
                  <Users className="w-4 h-4" /> Who were you with?
                </p>
                <Input
                  placeholder="Names or handles, separated by commas..."
                  aria-label="Who were you with? Names separated by commas"
                  value={companionsText}
                  onChange={(e) => setCompanionsText(e.target.value)}
                />
                <p className="text-xs text-stub-muted mt-1">
                  e.g. Sarah, @mikejones, my brother. After saving, you can invite each person from the show’s page.
                </p>
              </div>

              <fieldset className="mt-6 border-t border-stub-border pt-4">
                <legend className="text-sm font-semibold text-stub-text">More about the show (optional)</legend>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_5rem]">
                  <div>
                    <label htmlFor="stub-genre" className="block text-xs text-stub-muted mb-1">Genre</label>
                    <input
                      id="stub-genre"
                      type="text"
                      list="stub-genres"
                      value={genre}
                      onChange={(e) => setGenre(e.target.value)}
                      maxLength={40}
                      className="w-full min-h-11 bg-stub-surface border rounded-lg px-3 text-base text-stub-text"
                    />
                    <datalist id="stub-genres">
                      {GENRE_LIST.map((g) => <option key={g} value={g} />)}
                    </datalist>
                  </div>
                  <div>
                    <label htmlFor="stub-city" className="block text-xs text-stub-muted mb-1">City</label>
                    <input
                      id="stub-city"
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      maxLength={80}
                      autoComplete="address-level2"
                      className="w-full min-h-11 bg-stub-surface border rounded-lg px-3 text-base text-stub-text"
                    />
                  </div>
                  <div>
                    <label htmlFor="stub-state" className="block text-xs text-stub-muted mb-1">State</label>
                    <input
                      id="stub-state"
                      type="text"
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      maxLength={3}
                      autoComplete="address-level1"
                      className="w-full min-h-11 bg-stub-surface border rounded-lg px-3 text-base uppercase text-stub-text"
                    />
                  </div>
                </div>
                <div className="mt-3">
                  <label htmlFor="stub-links" className="block text-xs text-stub-muted mb-1">Links, one per line</label>
                  <textarea
                    id="stub-links"
                    value={linksText}
                    onChange={(e) => setLinksText(e.target.value)}
                    aria-describedby="stub-links-help"
                    rows={3}
                    className="w-full bg-stub-surface border rounded-lg p-3 text-base text-stub-text"
                  />
                  <p id="stub-links-help" className="text-xs text-stub-muted mt-1">
                    A web address, or a name and an address: Review | https://example.com/review
                  </p>
                  {parseLinks(linksText).rejected.length > 0 && (
                    <p role="status" className="text-sm text-stub-coral mt-1">
                      {parseLinks(linksText).rejected.length === 1 ? 'One line is' : `${parseLinks(linksText).rejected.length} lines are`} not
                      a web address and will be left out.
                    </p>
                  )}
                </div>
                <div className="mt-3">
                  <label htmlFor="stub-notes" className="block text-xs text-stub-muted mb-1">Private notes</label>
                  <textarea
                    id="stub-notes"
                    value={privateNotes}
                    onChange={(e) => setPrivateNotes(e.target.value)}
                    aria-describedby="stub-notes-help"
                    rows={3}
                    maxLength={5000}
                    className="w-full bg-stub-surface border rounded-lg p-3 text-base text-stub-text"
                  />
                  <p id="stub-notes-help" className="text-xs text-stub-muted mt-1">Only you see these, even if the show is public.</p>
                </div>
              </fieldset>
            </div>
          )}

          {/* Step 3: Setlist */}
          {currentStep === 'setlist' && (
            <div>
              <h2 className="font-display font-bold text-stub-text text-xl mb-1">Setlist</h2>
              <p className="text-sm text-stub-muted mb-4">Add the songs they played. Partial is fine!</p>

              {/* Import from setlist.fm */}
              <button
                onClick={() => void handleSetlistImport()}
                disabled={setlistImporting || !selectedShow?.artist?.name}
                className="w-full mb-4 p-3 rounded-lg bg-stub-surface border border-stub-border flex items-center gap-3
                  hover:border-stub-amber/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {setlistImporting ? (
                  <BrandedSpinner size={20} className="text-stub-amber" />
                ) : (
                  <Music className="w-5 h-5 text-stub-amber" />
                )}
                <div className="text-left">
                  <div className="text-sm font-semibold text-stub-text">
                    {setlistImporting ? 'Importing…' : 'Import from setlist.fm'}
                  </div>
                  <div className="text-xs text-stub-muted">Auto-fill if available</div>
                </div>
              </button>

              {/* Song list */}
              <ol className="space-y-3 mb-4">
                {songs.map((song, idx) => {
                  const name = song.title.trim() || `song ${idx + 1}`;
                  const smallButton = 'inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2 text-xs font-mono font-bold disabled:cursor-not-allowed disabled:text-stub-border disabled:border-stub-border';
                  return (
                    <li key={song.id} className="flex flex-wrap items-center gap-2">
                      <span aria-hidden="true" className="w-6 text-center text-xs font-mono text-stub-muted shrink-0">
                        {idx + 1}
                      </span>
                      <input
                        value={song.title}
                        onChange={(e) => updateSong(song.id, { title: e.target.value })}
                        aria-label={`Song ${idx + 1} title`}
                        placeholder={`Song ${idx + 1}`}
                        className="flex-1 min-w-[9rem] min-h-11 bg-stub-surface border rounded-lg px-3
                          text-base text-stub-text placeholder:text-stub-muted"
                      />
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateSong(song.id, { encore: !song.encore })}
                          aria-pressed={song.encore}
                          className={`${smallButton} ${song.encore
                            ? 'bg-stub-amber/20 text-stub-amber border-stub-amber'
                            : 'bg-stub-surface text-stub-muted border-stub-border-light'}`}
                        >
                          Encore<span className="sr-only">: {name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSong(song.id, 'up')}
                          disabled={idx === 0}
                          aria-label={`Move ${name} up`}
                          className={`${smallButton} border-stub-border-light text-stub-text`}
                        >
                          <ChevronUp className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSong(song.id, 'down')}
                          disabled={idx === songs.length - 1}
                          aria-label={`Move ${name} down`}
                          className={`${smallButton} border-stub-border-light text-stub-text`}
                        >
                          <ChevronDown className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSong(song.id)}
                          aria-label={`Remove ${name}`}
                          className={`${smallButton} border-stub-border-light text-stub-coral`}
                        >
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>

              <Button variant="ghost" size="sm" className="w-full" onClick={addSong}>
                + Add song
              </Button>
            </div>
          )}

          {/* Step 4: Story */}
          {currentStep === 'story' && (
            <div>
              <h2 className="font-display font-bold text-stub-text text-xl mb-1">Tell the Story</h2>
              <p className="text-sm text-stub-muted mb-4">What made this show special?</p>

              {/* Prompt chips */}
              <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Story prompts">
                {[
                  "What's the one moment you'll tell people about?",
                  'How did the energy shift throughout the set?',
                  'Was there a song that hit different live?',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() =>
                      setNarrative((prev) =>
                        prev.trim() ? `${prev}\n\n${prompt} ` : `${prompt} `
                      )
                    }
                    className="text-left px-3 py-2 rounded-lg bg-stub-surface border border-stub-border text-sm text-stub-muted
                      hover:border-stub-amber/50 hover:text-stub-text transition-colors"
                  >
                    <span className="text-stub-amber mr-1">✦</span> {prompt}
                  </button>
                ))}
              </div>

              <div className="relative">
                <textarea
                  id="narrative-textarea"
                  aria-label="Your story about the show"
                  aria-describedby="narrative-char-count"
                  value={narrative}
                  onChange={(e) => setNarrative(e.target.value)}
                  className="w-full h-48 bg-stub-surface border border-stub-border rounded-lg p-3
                    text-stub-text placeholder:text-stub-muted/50 text-sm
                    focus:outline-none focus:border-stub-amber/50 focus:ring-1 focus:ring-stub-amber/20
                    resize-none"
                  placeholder="Write your story here…"
                  maxLength={2000}
                />
                <p
                  id="narrative-char-count"
                  className={`text-right text-xs mt-1 font-mono transition-colors
                    ${narrative.length >= 2000
                      ? 'text-stub-coral'
                      : narrative.length >= 1800
                        ? 'text-stub-amber'
                        : 'text-stub-muted'
                    }`}
                >
                  {narrative.length}/2000
                </p>
              </div>
            </div>
          )}

          {/* Pre-event: Going step */}
          {currentStep === 'going' && (
            <div>
              <h2 className="font-display font-bold text-stub-text text-xl mb-1">You're Going! 🎶</h2>
              <p className="text-sm text-stub-muted mb-6">Claim your spot and let people know.</p>

              <div className="mb-6">
                <p className="text-sm text-stub-text mb-2 flex items-center gap-1.5">
                  <Users className="w-4 h-4" /> Who are you going with?
                </p>
                <Input
                  placeholder="Names or handles, separated by commas..."
                  aria-label="Who are you going with? Names separated by commas"
                  value={companionsText}
                  onChange={(e) => setCompanionsText(e.target.value)}
                />
                <p className="text-xs text-stub-muted mt-1">
                  e.g. Sarah, @mikejones, my brother. After saving, you can invite each person from the show’s page.
                </p>
              </div>

              <div>
                <p className="text-sm text-stub-text mb-2 flex items-center gap-1.5">
                  <Eye className="w-4 h-4" /> Who can see this?
                </p>
                <div className="space-y-2">
                  {([
                    { value: 'public' as const, label: 'Public', desc: 'Anyone signed in can see this show' },
                    { value: 'friends' as const, label: 'Friends Only', desc: 'Works like Private for now' },
                    { value: 'private' as const, label: 'Private', desc: 'Just for you' },
                  ]).map(({ value, label, desc }) => (
                    <button
                      key={value}
                      onClick={() => setVisibility(value)}
                      className={`w-full text-left p-3 rounded-lg transition-colors
                        ${visibility === value
                          ? 'bg-stub-amber/10 border-2 border-stub-amber'
                          : 'bg-stub-surface border border-stub-border hover:border-stub-amber/50'
                        }`}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-sm font-semibold text-stub-text">{label}</div>
                          <div className="text-xs text-stub-muted">{desc}</div>
                        </div>
                        {visibility === value && <Check className="w-4 h-4 text-stub-amber" />}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Publish */}
          {currentStep === 'publish' && (
            <div>
              <h2 className="font-display font-bold text-stub-text text-xl mb-1">Ready to publish?</h2>
              <p className="text-sm text-stub-muted mb-6">Choose who can see your Stub.</p>

              <div className="space-y-2 mb-6" role="group" aria-label="Who can see this show">
                {([
                  { value: 'public' as const, label: 'Public', desc: 'Anyone signed in can see this show' },
                  { value: 'friends' as const, label: 'Friends Only', desc: 'Works like Private for now' },
                  { value: 'private' as const, label: 'Private', desc: 'Just for you' },
                ]).map(({ value, label, desc }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={visibility === value}
                    onClick={() => setVisibility(value)}
                    className={`w-full text-left p-3 rounded-lg transition-colors border-2
                      ${visibility === value
                        ? 'bg-stub-amber/10 border-stub-amber'
                        : 'bg-stub-surface border-stub-border-light hover:bg-stub-surface-hover'
                      }`}
                  >
                    <span className="flex items-center justify-between">
                      <span>
                        <span className="block text-sm font-semibold text-stub-text">{label}</span>
                        <span className="block text-xs text-stub-muted">{desc}</span>
                      </span>
                      {visibility === value && <Check className="w-4 h-4 text-stub-amber" aria-hidden="true" />}
                    </span>
                  </button>
                ))}
              </div>

              {publicBlocked && (
                <div role="alert" className="mb-6 rounded-lg border border-stub-coral p-3">
                  <p className="text-sm font-semibold text-stub-text">
                    {undescribedPhotos === 1 ? 'One photo has' : `${undescribedPhotos} photos have`} no description yet.
                  </p>
                  <p className="mt-1 text-sm text-stub-muted">
                    A public show needs a description on every photo, so people using a screen reader are not left out.
                    Add the descriptions, or keep this show private for now.
                  </p>
                  <button
                    type="button"
                    onClick={() => setCurrentStep(isPreEvent ? 'going' : 'capture')}
                    className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-stub-amber underline underline-offset-4"
                  >
                    Go back and describe the photos
                  </button>
                </div>
              )}

              {/* Photo summary */}
              {photos.length > 0 && (
                <div className="mb-4">
                  <p className="text-xs text-stub-muted uppercase tracking-wider mb-2">
                    {photos.length} photo{photos.length !== 1 ? 's' : ''} attached
                  </p>
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {photos.map((photo) => (
                      <div key={photo.id} className="w-12 h-12 rounded-lg overflow-hidden shrink-0">
                        <img src={photo.preview} alt="" className="w-full h-full object-cover" />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <Card glow="amber" className="mb-6">
                <p className="text-xs text-stub-muted text-center">Stub preview will appear here</p>
              </Card>

              <Button
                variant="primary"
                size="lg"
                className="w-full"
                onClick={handlePublish}
                disabled={isPublishing || publicBlocked}
              >
                {isPublishing
                  ? (isEditMode ? 'Updating...' : 'Publishing...')
                  : isEditMode
                    ? 'Update Stub'
                    : isPreEvent ? "I'm Going!" : 'Publish Stub'}
              </Button>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Navigation buttons */}
      <div className="flex justify-between mt-8">
        <Button variant="ghost" onClick={prevStep} icon={<ArrowLeft className="w-4 h-4" />}>
          {stepIndex === 0 ? 'Cancel' : 'Back'}
        </Button>
        {currentStep !== 'publish' && (
          <Button
            variant="primary"
            onClick={nextStep}
            icon={<ArrowRight className="w-4 h-4" />}
            disabled={currentStep === 'identify' && !selectedShow}
          >
            {currentStep === 'identify' ? 'Continue' : 'Next'}
          </Button>
        )}
      </div>
    </div>
  );
}
