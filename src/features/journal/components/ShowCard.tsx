import { Link } from 'react-router-dom';
import type { CSSProperties } from 'react';
import type { StubRecord } from '@/types';
import type { Festival } from '../lib/festival';
import { cityLine, formatShowDate, hashOf } from '../lib/format';
import { leadArt } from '../lib/photos';

interface ShowArtProps {
  stub: StubRecord;
  festival?: Festival<StubRecord> | null;
  /** Larger type, for the show page. */
  big?: boolean;
  /** Alt text for the photo. Leave empty where the art sits beside the same words as text. */
  alt?: string;
}

/**
 * A stub's picture: a photo the owner chose, else the show's poster, else their first photo,
 * else a typographic card made from the artist, venue and date. The typographic layout is
 * picked from the stub's id, so a show always looks the same.
 */
export function ShowArt({ stub, festival, big = false, alt = '' }: ShowArtProps): React.JSX.Element {
  const art = leadArt(stub);
  const longestWord = stub.artistName.split(/\s+/).reduce((n, word) => Math.max(n, word.length), 4);
  const style = { '--len': Math.min(longestWord, 14) } as CSSProperties;

  return (
    <div className="sb-art">
      {art ? (
        <img src={art.src} alt={alt} loading="lazy" decoding="async" className={art.fit === 'contain' ? 'sb-fit' : undefined} />
      ) : (
        <div className={`sb-tp v${hashOf(stub.id) % 4}${big ? ' big' : ''}${festival ? ' stamped' : ''}`} style={style} aria-hidden={alt ? undefined : true}>
          <span className="sb-tp-shape" />
          <p className="sb-tp-name"><span>{stub.artistName}</span></p>
          <p className="sb-tp-foot">
            {stub.venueName}
            <br />
            {formatShowDate(stub, 'short')}
          </p>
        </div>
      )}
      {festival && <span className="sb-stamp" aria-hidden="true">{festival.short}</span>}
    </div>
  );
}

interface ShowCardProps {
  stub: StubRecord;
  festival?: Festival<StubRecord> | null;
  /** Where the card leads. A past "going" stub leads to the capture form instead of its page. */
  to: string;
  /** Extra line under the place, such as "Tap to capture". */
  note?: string;
}

/** One show in the grid. The whole card is a single link. */
export function ShowCard({ stub, festival, to, note }: ShowCardProps): React.JSX.Element {
  const rating = stub.rating ?? 0;
  const city = cityLine(stub);
  return (
    <li>
      <Link to={to} className="group block rounded-md">
        <ShowArt stub={stub} festival={festival} />
        <div className="pt-2">
          <p className="font-mono text-xs text-stub-muted">{formatShowDate(stub)}</p>
          <h3 className="mt-0.5 font-display text-xl font-extrabold uppercase leading-none tracking-wide text-stub-text group-hover:text-stub-amber break-words">
            {stub.artistName}
          </h3>
          <p className="mt-1 text-sm leading-snug text-stub-muted">
            {stub.venueName}
            {city && <span className="block">{city}</span>}
          </p>
          {festival && <p className="sr-only">Part of {festival.name} {festival.year}</p>}
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stub-muted">
            {stub.status === 'going' && (
              <span className="rounded-full border border-stub-cyan px-2 py-0.5 font-medium text-stub-cyan">Going</span>
            )}
            {rating > 0 && (
              <span>
                <span aria-hidden="true">★ {rating}</span>
                <span className="sr-only">Rated {rating} out of 5</span>
              </span>
            )}
            {note && <span className="font-medium text-stub-amber">{note}</span>}
          </p>
        </div>
      </Link>
    </li>
  );
}
