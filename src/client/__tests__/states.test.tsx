// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EmptyState, ErrorState, LoadingState } from '../components';

describe('通用状态组件', () => {
  it('EmptyState 展示标题、描述与操作区', () => {
    render(
      <EmptyState
        title="暂无客户"
        description="新建第一个客户后即可开始跟进"
        action={<button type="button">新建客户</button>}
      />,
    );
    expect(screen.getByText('暂无客户')).toBeInTheDocument();
    expect(screen.getByText('新建第一个客户后即可开始跟进')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新建客户' })).toBeInTheDocument();
  });

  it('LoadingState 提供无障碍加载状态', () => {
    render(<LoadingState tip="正在加载数据" />);
    expect(screen.getByRole('status')).toHaveTextContent('正在加载数据');
  });

  it('ErrorState 展示错误信息并支持重试', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<ErrorState title="加载失败" message="网络异常，请稍后重试" onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('网络异常，请稍后重试');
    await user.click(screen.getByRole('button', { name: /重\s*试/ }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
