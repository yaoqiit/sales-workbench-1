import { Alert, Button } from 'antd';

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryText?: string;
}

export function ErrorState({
  title = '加载失败',
  message,
  onRetry,
  retryText = '重试',
}: ErrorStateProps) {
  return (
    <div className="ui-error">
      <Alert
        type="error"
        showIcon
        title={title}
        description={message}
        action={
          onRetry !== undefined ? (
            <Button size="small" onClick={onRetry}>
              {retryText}
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}
