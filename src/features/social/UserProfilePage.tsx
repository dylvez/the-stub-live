import { useState, useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { collection, query, where, orderBy, getDocs } from 'firebase/firestore';
import { motion } from 'framer-motion';
import {
  ArrowLeft, MapPin, Calendar, Star, Ticket, UserPlus, UserMinus,
} from 'lucide-react';
import { BrandedSpinner } from '@/components/ui/BrandedSpinner';
import { Card, Badge, Button } from '@/components/ui';
import { db } from '@/services/firebase/config';
import { followUser, getProfile, unfollowUser, type PublicProfile } from '@/services/firebase/profiles';
import { useAuth } from '@/contexts/AuthContext';
import type { StubRecord } from '@/types';
import { ShowArt } from '@/features/journal/components/ShowCard';
import { formatShowDate } from '@/features/journal/lib/format';
import { sortStubs } from '@/features/journal/lib/filters';

/**
 * A public show as others see it: photos without a description are left out, as on the show
 * page, so the card picture is the poster or a described photo.
 */
function asSeenByOthers(stub: StubRecord): StubRecord {
  return { ...stub, photos: (stub.photos ?? []).filter((p) => !!p.alt?.trim()) };
}

export function UserProfilePage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [stubs, setStubs] = useState<StubRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [followLoading, setFollowLoading] = useState(false);

  const isOwnProfile = user?.uid === id;
  const isFollowing = !!user && (profile?.followers.includes(user.uid) ?? false);

  useEffect(() => {
    if (!id) return;

    async function load(): Promise<void> {
      try {
        // Only the public part of a person is readable by others.
        setProfile(await getProfile(id!));

        // Fetch their public stubs
        const q = query(
          collection(db, 'stubs'),
          where('userId', '==', id),
          where('visibility', '==', 'public'),
          orderBy('createdAt', 'desc'),
        );
        const snapshot = await getDocs(q);
        // In the order the shows happened, newest first, not the order they were added.
        setStubs(sortStubs(snapshot.docs.map((d) => asSeenByOthers({ ...(d.data() as StubRecord), id: d.id })), 'date', 'descending'));
      } catch (err) {
        console.warn('Failed to load user profile:', err);
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [id]);

  async function handleFollow(): Promise<void> {
    if (!user?.uid || !id || isOwnProfile) return;
    setFollowLoading(true);
    try {
      const me = user.uid;
      if (isFollowing) {
        await unfollowUser(me, id);
        setProfile((p) => (p ? { ...p, followers: p.followers.filter((f) => f !== me) } : p));
      } else {
        await followUser(me, id);
        setProfile((p) => (p ? { ...p, followers: [...p.followers, me] } : p));
      }
    } catch (err) {
      console.warn('Follow/unfollow failed:', err);
    } finally {
      setFollowLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-2 border-stub-amber border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-stub-muted">
        <img width={128} height={128} src="/images/empty-user-notfound.jpg" alt="User not found" className="w-32 h-32 mb-4 opacity-80" />
        User not found.
      </div>
    );
  }

  return (
    <div className="pb-8">
      {/* Header */}
      <Helmet><title>{`${profile.displayName || 'Profile'} — The Stub Live`}</title></Helmet>
      <div className="px-4 pt-4">
        <button
          type="button"
          aria-label="Back"
          onClick={() => navigate(-1)}
          className="p-2 -ml-2 text-stub-muted hover:text-stub-text transition-colors"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* Profile info */}
      <div className="px-4 flex items-start gap-4 mb-6">
        <div className="w-16 h-16 rounded-full overflow-hidden bg-stub-border shrink-0">
          {profile.avatar ? (
            <img src={profile.avatar} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-stub-amber to-stub-coral flex items-center justify-center">
              <span className="text-xl font-bold text-stub-bg">
                {(profile.displayName ?? 'U').charAt(0)}
              </span>
            </div>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <h1 className="font-display font-bold text-stub-text text-xl truncate">
            {profile.displayName}
          </h1>
          {profile.handle && (
            <p className="text-sm text-stub-muted">@{profile.handle}</p>
          )}
          {profile.bio && (
            <p className="text-sm text-stub-text/80 mt-2">{profile.bio}</p>
          )}
        </div>
      </div>

      {/* Follow button + stats */}
      <div className="px-4 flex items-center gap-4 mb-6">
        {!isOwnProfile && user && (
          <Button
            variant={isFollowing ? 'secondary' : 'primary'}
            size="sm"
            icon={followLoading
              ? <BrandedSpinner size={14} />
              : isFollowing
                ? <UserMinus className="w-3.5 h-3.5" />
                : <UserPlus className="w-3.5 h-3.5" />
            }
            onClick={handleFollow}
            disabled={followLoading}
          >
            {isFollowing ? 'Unfollow' : 'Follow'}
          </Button>
        )}
        <div className="flex gap-4 text-center">
          <div>
            <div className="text-sm font-display font-bold text-stub-text">{stubs.length}</div>
            <div className="text-xs text-stub-muted">Shows</div>
          </div>
          <div>
            <div className="text-sm font-display font-bold text-stub-text">{profile.followers.length}</div>
            <div className="text-xs text-stub-muted">Followers</div>
          </div>
          <div>
            <div className="text-sm font-display font-bold text-stub-text">{profile.following.length}</div>
            <div className="text-xs text-stub-muted">Following</div>
          </div>
        </div>
      </div>

      {/* Public stubs */}
      <div className="px-4">
        <h2 className="font-display font-bold text-stub-text text-lg mb-3 flex items-center gap-2">
          <Ticket className="w-5 h-5 text-stub-amber" />
          Shows
          <span className="text-xs font-mono text-stub-muted ml-auto">{stubs.length}</span>
        </h2>

        {stubs.length === 0 ? (
          <div className="text-center py-8 text-stub-muted text-sm">
            No public shows yet.
          </div>
        ) : (
          <div className="space-y-3">
            {stubs.map((stub) => {
              const rating = stub.rating ?? 0;
              const highlights = stub.highlights ?? [];
              return (
                <motion.div key={stub.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                  <Card hover className="paper-grain cursor-pointer" onClick={() => navigate(`/stub/${stub.id}`)}>
                    <div className="flex gap-3">
                      <div className="w-16 shrink-0">
                        <ShowArt stub={stub} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <Link to={`/stub/${stub.id}`} onClick={(e) => e.stopPropagation()} className="block truncate font-display text-base font-bold text-stub-text underline-offset-4 hover:underline">
                          {stub.artistName}
                        </Link>
                        <div className="text-xs text-stub-muted flex items-center gap-1 mt-0.5">
                          <MapPin className="w-3 h-3" aria-hidden="true" />
                          {stub.venueName}
                        </div>
                        <div className="text-xs font-mono text-stub-muted flex items-center gap-1 mt-0.5">
                          <Calendar className="w-3 h-3" aria-hidden="true" />
                          {formatShowDate(stub, 'card')}
                        </div>
                        {rating > 0 && (
                          <div className="flex items-center gap-0.5 mt-2" role="img" aria-label={`Rated ${rating} out of 5`}>
                            {[1, 2, 3, 4, 5].map((i) => (
                              <Star key={i} aria-hidden="true" className={`w-3.5 h-3.5 ${i <= rating ? 'fill-stub-amber text-stub-amber' : 'text-stub-border'}`} />
                            ))}
                          </div>
                        )}
                        {highlights.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {highlights.slice(0, 3).map((h) => (
                              <Badge key={h} variant="amber" className="text-xs">{h}</Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </Card>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
