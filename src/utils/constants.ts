export const REACTION_EMOJIS = ['🔥', '🎶', '💀', '🤘', '❤️', '😭'] as const;

/** Map reaction types to their icon image paths */
export const REACTION_ICONS: Record<string, string> = {
  '🔥': '/images/reaction-fire.png',
  '🎶': '/images/reaction-music.png',
  '💀': '/images/reaction-skull.png',
  '🤘': '/images/reaction-rock.png',
  '❤️': '/images/reaction-heart.png',
  '😭': '/images/reaction-crying.png',
};

export const GENRE_LIST = [
  'Rock', 'Indie', 'Alternative', 'Metal', 'Punk', 'Pop', 'Hip-Hop',
  'R&B', 'Jazz', 'Blues', 'Electronic', 'Dance', 'Folk', 'Country',
  'Soul', 'Funk', 'Reggae', 'Classical', 'Latin', 'World',
  'Experimental', 'Ambient', 'Hardcore', 'Emo', 'Shoegaze',
  'Post-Rock', 'Math Rock', 'Noise', 'Afrobeat', 'Psychedelic',
] as const;

