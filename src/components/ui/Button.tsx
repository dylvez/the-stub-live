import type { ReactNode, MouseEventHandler } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'tinted';
type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';
type ButtonShape = 'default' | 'pill';
type TintColor = 'amber' | 'coral' | 'cyan' | 'green' | 'violet';

interface ButtonBaseProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  shape?: ButtonShape;
  tintColor?: TintColor;
  children: ReactNode;
  icon?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  type?: 'button' | 'submit' | 'reset';
}

interface ButtonAsButton extends ButtonBaseProps {
  href?: undefined;
  target?: undefined;
  rel?: undefined;
  onClick?: MouseEventHandler<HTMLButtonElement>;
}

interface ButtonAsAnchor extends ButtonBaseProps {
  href: string;
  target?: string;
  rel?: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
}

export type ButtonProps = ButtonAsButton | ButtonAsAnchor;

// The poster look (Phase F): square corners, a 2px edge, no glows. One solid amber button per
// screen (primary); the rest are outlined in their own colour. A coloured edge or text is
// always 3:1 or better against the page, as tests/unit/contrast.test.ts checks.
const baseVariantStyles: Record<Exclude<ButtonVariant, 'tinted'>, string> = {
  primary: 'bg-stub-amber text-stub-bg hover:bg-stub-amber-dim font-semibold border-2 border-stub-amber hover:border-stub-amber-dim',
  secondary: 'bg-transparent text-stub-text border-2 border-stub-text hover:bg-stub-surface-hover font-semibold',
  ghost: 'text-stub-muted hover:text-stub-text hover:bg-stub-surface border-2 border-transparent',
  danger: 'bg-transparent text-stub-coral border-2 border-stub-coral hover:bg-stub-coral/10 font-semibold',
};

const tintStyles: Record<TintColor, string> = {
  amber: 'bg-transparent text-stub-amber border-2 border-stub-amber hover:bg-stub-amber/10 font-semibold',
  coral: 'bg-transparent text-stub-coral border-2 border-stub-coral hover:bg-stub-coral/10 font-semibold',
  cyan: 'bg-transparent text-stub-cyan border-2 border-stub-cyan hover:bg-stub-cyan/10 font-semibold',
  green: 'bg-transparent text-stub-green border-2 border-stub-green hover:bg-stub-green/10 font-semibold',
  violet: 'bg-transparent text-stub-violet border-2 border-stub-violet hover:bg-stub-violet/10 font-semibold',
};

const sizeStyles: Record<ButtonSize, string> = {
  xs: 'px-2 min-h-8 text-xs gap-1',
  sm: 'px-3 min-h-9 text-sm gap-1.5',
  md: 'px-4 min-h-11 text-sm gap-2',
  lg: 'px-6 min-h-12 text-base gap-2',
};

export function Button(props: ButtonProps): React.JSX.Element {
  const {
    variant = 'primary',
    size = 'md',
    tintColor = 'amber',
    children,
    icon,
    loading,
    disabled,
    className = '',
    type = 'button',
  } = props;

  const variantClass = variant === 'tinted'
    ? tintStyles[tintColor]
    : baseVariantStyles[variant];
  // `shape` is still accepted from callers, but every button now has the same square corners.
  const shapeClass = 'rounded-md';

  const classes = `inline-flex items-center justify-center transition-colors cursor-pointer
    ${variantClass} ${sizeStyles[size]} ${shapeClass}
    ${disabled || loading ? 'opacity-50 cursor-not-allowed' : ''}
    ${className}`;

  const content = (
    <>
      {loading ? (
        <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
      ) : icon ? (
        <span className="shrink-0">{icon}</span>
      ) : null}
      {children}
    </>
  );

  if (props.href) {
    return (
      <a
        href={props.href}
        target={props.target}
        rel={props.rel}
        className={classes}
        onClick={props.onClick as MouseEventHandler<HTMLAnchorElement>}
      >
        {content}
      </a>
    );
  }

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      onClick={(props as ButtonAsButton).onClick}
    >
      {content}
    </button>
  );
}
