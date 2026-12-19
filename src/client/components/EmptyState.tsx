import type { ReactNode } from 'react';
import { Empty } from 'antd';

export interface EmptyStateProps {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="ui-empty">
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={
          <div className="ui-empty-text">
            {title !== undefined && <div className="ui-empty-title">{title}</div>}
            {description !== undefined && <div className="ui-empty-desc">{description}</div>}
          </div>
        }
      >
        {action !== undefined && <div className="ui-empty-action">{action}</div>}
      </Empty>
    </div>
  );
}
