import { useNavigate } from 'react-router-dom';
import { Button } from './Button';

interface EmptyStateProps {
  image?: string;
  title: string;
  description?: string;
  action?: { label: string; to?: string; onClick?: () => void };
  /** Make the title the page's main heading, when the empty state is the whole page. */
  pageHeading?: boolean;
}

export function EmptyState({ image, title, description, action, pageHeading = false }: EmptyStateProps): React.JSX.Element {
  const navigate = useNavigate();

  return (
    <div className="flex flex-col items-center justify-center h-64 text-center gap-4">
      {image && <img width={128} height={128} src={image} alt="" className="w-32 h-32 opacity-80" />}
      <div>
        {pageHeading
          ? <h1 className="font-display font-semibold text-stub-text">{title}</h1>
          : <p className="font-display font-semibold text-stub-text">{title}</p>}
        {description && <p className="text-sm text-stub-muted mt-1">{description}</p>}
      </div>
      {action && (
        <Button
          variant="secondary"
          onClick={action.onClick ?? (action.to ? () => navigate(action.to!) : undefined)}
        >
          {action.label}
        </Button>
      )}
    </div>
  );
}
