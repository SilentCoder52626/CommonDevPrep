import { Compass } from 'lucide-react';
import { EmptyState } from '@/components/common/Feedback';
import { ButtonLink } from '@/components/common/Button';
import { useDocumentTitle } from '@/hooks/useMisc';

export default function NotFoundPage({ message }: { message?: string }) {
  useDocumentTitle('Not found');
  return (
    <EmptyState
      icon={Compass}
      title="This page does not exist"
      action={
        <ButtonLink to="/" variant="primary">
          Go to dashboard
        </ButtonLink>
      }
    >
      {message ?? 'The link may be outdated, or the question may have been renamed in the Markdown sources.'}
    </EmptyState>
  );
}
