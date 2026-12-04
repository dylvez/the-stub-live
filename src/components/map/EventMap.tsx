import { useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { GoogleMap, useJsApiLoader, MarkerF, InfoWindowF } from '@react-google-maps/api';
import { apiKeys } from '@/services/api/config';
import type { EventData, VenueData, ArtistData } from '@/types';

// Dark map style matching app's stub-bg
const DARK_MAP_STYLE: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#1a1816' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0d0d0d' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8a8580' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2a2724' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#1a1816' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0e1626' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#222018' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1a1f14' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#222018' }] },
];

interface EventMapProps {
  events: EventData[];
  venues: Map<string, VenueData>;
  artists: Map<string, ArtistData>;
  centerLat: number;
  centerLng: number;
}

interface VenueCluster {
  venue: VenueData;
  events: EventData[];
}

export function EventMap({
  events,
  venues,
  artists,
  centerLat,
  centerLng,
}: EventMapProps): React.JSX.Element {
  const navigate = useNavigate();
  const [selectedVenue, setSelectedVenue] = useState<string | null>(null);

  const { isLoaded } = useJsApiLoader({
    googleMapsApiKey: apiKeys.googleMaps ?? '',
  });

  // Group events by venue
  const venueClusters = useMemo(() => {
    const clusters = new Map<string, VenueCluster>();
    for (const event of events) {
      const venue = venues.get(event.venueId);
      if (!venue || !venue.lat || !venue.lng) continue;

      if (!clusters.has(event.venueId)) {
        clusters.set(event.venueId, { venue, events: [] });
      }
      clusters.get(event.venueId)!.events.push(event);
    }
    return Array.from(clusters.values());
  }, [events, venues]);

  const onMapClick = useCallback(() => {
    setSelectedVenue(null);
  }, []);

  if (!isLoaded) {
    return (
      <div className="flex items-center justify-center h-96 bg-stub-surface rounded-lg border border-stub-border">
        <div className="w-8 h-8 border-2 border-stub-amber border-t-transparent rounded-full animate-spin" aria-hidden="true" />
        <span className="sr-only" role="status">Loading the map</span>
      </div>
    );
  }

  return (
    <section aria-label="Map of shows" className="space-y-2">
    <p className="text-sm text-stub-muted">
      Every show on this map is also in the List view, which works with a keyboard and screen reader.
    </p>
    <div className="rounded-lg overflow-hidden border border-stub-border h-[500px]">
      <GoogleMap
        mapContainerStyle={{ width: '100%', height: '100%' }}
        center={{ lat: centerLat, lng: centerLng }}
        zoom={11}
        onClick={onMapClick}
        options={{
          styles: DARK_MAP_STYLE,
          disableDefaultUI: true,
          zoomControl: true,
          fullscreenControl: true,
        }}
      >
        {venueClusters.map((cluster) => (
          <MarkerF
            key={cluster.venue.id}
            position={{ lat: cluster.venue.lat, lng: cluster.venue.lng }}
            onClick={() => setSelectedVenue(cluster.venue.id)}
            title={`${cluster.venue.name}: ${cluster.events.length} ${cluster.events.length === 1 ? 'show' : 'shows'}`}
            label={{
              text: String(cluster.events.length),
              color: '#0A0A12',
              fontWeight: 'bold',
              fontSize: '11px',
            }}
            icon={{
              path: 'M12 0C7.6 0 4 3.6 4 8c0 5.4 8 16 8 16s8-10.6 8-16c0-4.4-3.6-8-8-8z',
              fillColor: '#E8A838',
              fillOpacity: 1,
              strokeColor: '#0A0A12',
              strokeWeight: 1,
              scale: 1.5,
              anchor: new google.maps.Point(12, 24),
              labelOrigin: new google.maps.Point(12, 9),
            }}
          />
        ))}

        {selectedVenue && (() => {
          const cluster = venueClusters.find((c) => c.venue.id === selectedVenue);
          if (!cluster) return null;
          return (
            <InfoWindowF
              position={{ lat: cluster.venue.lat, lng: cluster.venue.lng }}
              onCloseClick={() => setSelectedVenue(null)}
            >
              {/* Google draws this pop-up on white, outside the app's theme, so its colours are fixed. */}
              <div className="p-2 max-w-[250px]" style={{ background: '#161324', color: '#EEEAF0' }}>
                <button
                  type="button"
                  className="block min-h-6 text-left font-bold text-sm mb-1 underline-offset-4 hover:underline"
                  style={{ color: '#E8A838' }}
                  onClick={() => navigate(`/venue/${cluster.venue.id}`)}
                >
                  {cluster.venue.name}
                </button>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {cluster.events.slice(0, 5).map((event) => {
                    const artist = artists.get(event.artistIds[0]);
                    const d = event.date.toDate();
                    return (
                      <button
                        type="button"
                        key={event.id}
                        className="block w-full text-left hover:underline underline-offset-4"
                        style={{ borderBottom: '1px solid #2A2730', paddingBottom: '4px', color: '#EEEAF0' }}
                        onClick={() => navigate(`/artist/${event.artistIds[0]}`)}
                      >
                        <span className="block" style={{ fontSize: '13px', fontWeight: 600 }}>
                          {artist?.name ?? 'Unknown Artist'}
                        </span>
                        <span className="block" style={{ fontSize: '12px', color: '#A39FB3' }}>
                          {d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                        </span>
                      </button>
                    );
                  })}
                  {cluster.events.length > 5 && (
                    <div style={{ fontSize: '12px', color: '#A39FB3' }}>
                      +{cluster.events.length - 5} more shows
                    </div>
                  )}
                </div>
              </div>
            </InfoWindowF>
          );
        })()}
      </GoogleMap>
    </div>
    </section>
  );
}
