import type { ReactNode, HTMLAttributes } from 'react';

type GlowColor = 'amber' | 'coral' | 'cyan' | 'violet';
type AccentColor = 'amber' | 'coral' | 'cyan' | 'violet' | 'green' | 'orange';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  hover?: boolean;
  /**
   * Glow effect for emphasis. Use sparingly:
   * - Primary content cards: EventPage AI briefing, ArtistPage briefing
   * - Do NOT apply to list cards (EventCard) or secondary containers
   */
  glow?: GlowColor;
  /** Genre-based accent color for border tinting */
  accent?: AccentColor;
  /** Apply torn-edge-right class (a ticket stub tear on the right edge) */
  torn?: boolean;
  padding?: boolean;
  /**
   * The whole card is one control: it takes keyboard focus and Enter or Space runs onClick.
   * Only for cards with no buttons or links inside; a card that holds controls needs its own
   * keyboard way in instead.
   */
  pressable?: boolean;
}

// The poster look (Phase F): a hairline box for plain content; a 2px edge in the control
// colour for anything you can press. `glow` and `accent` are still accepted from callers but no
// longer tint or glow: one quiet box style everywhere.
export function Card({
  children,
  hover = false,
  glow,
  accent,
  torn = false,
  padding = true,
  pressable = false,
  className = '',
  ...props
}: CardProps): React.JSX.Element {
  void glow; void accent;
  const interactive = hover || pressable;
  const control = pressable && props.onClick
    ? {
        role: props.role ?? 'button',
        tabIndex: 0,
        onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
          props.onKeyDown?.(e);
          if (e.defaultPrevented || e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.currentTarget.click();
          }
        },
      }
    : {};
  return (
    <div
      className={`bg-stub-surface rounded-lg
        ${interactive ? 'border-2 border-stub-border-light hover:border-stub-text hover:bg-stub-surface-hover transition-colors cursor-pointer' : 'border border-stub-border'}
        ${torn ? 'torn-edge-right' : ''}
        ${padding ? 'p-4' : ''}
        ${className}`}
      {...props}
      {...control}
    >
      {children}
    </div>
  );
}
