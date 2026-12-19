import { Spin } from 'antd';

export interface LoadingStateProps {
  tip?: string;
}

export function LoadingState({ tip = '加载中…' }: LoadingStateProps) {
  return (
    <div className="ui-loading" role="status" aria-live="polite">
      <Spin />
      <span className="ui-loading-tip">{tip}</span>
    </div>
  );
}
