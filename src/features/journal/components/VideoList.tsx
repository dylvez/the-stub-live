import { useState } from 'react';
import type { StubVideo } from '@/types';

/**
 * Videos from the night. Nothing loads from YouTube, and nothing plays, until the person
 * presses Play. Captions are asked for by default; whether a video has them is up to whoever
 * uploaded it.
 */
export function VideoList({ videos }: { videos: StubVideo[] }): React.JSX.Element {
  const [playing, setPlaying] = useState<Set<string>>(new Set());
  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {videos.map((video) => {
        const isPlaying = playing.has(video.videoId);
        return (
          <li key={video.videoId}>
            <div className="relative aspect-video overflow-hidden rounded-md border border-stub-border bg-black">
              {isPlaying ? (
                <iframe
                  className="absolute inset-0 h-full w-full"
                  src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.videoId)}?autoplay=1&cc_load_policy=1&rel=0`}
                  title={video.title}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setPlaying((current) => new Set(current).add(video.videoId))}
                  className="absolute inset-0 flex h-full w-full items-center justify-center text-white"
                >
                  <span className="inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-white bg-black px-5 text-base font-semibold">
                    <span aria-hidden="true">▶</span>
                    Play<span className="sr-only">: {video.title}</span>
                  </span>
                </button>
              )}
            </div>
            <p className="mt-1 text-sm text-stub-text">{video.title}</p>
            {video.channel && <p className="text-sm text-stub-muted">From {video.channel} on YouTube</p>}
          </li>
        );
      })}
    </ul>
  );
}
