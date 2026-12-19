import type { ReactNode } from 'react';

export interface PageContainerProps {
  children: ReactNode;
  className?: string;
}

export function PageContainer({ children, className }: PageContainerProps) {
  return (
    <div className={className === undefined ? 'ui-page' : `ui-page ${className}`}>{children}</div>
  );
}
