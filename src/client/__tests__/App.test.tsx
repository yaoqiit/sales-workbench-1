// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { authSuccess, mockFetch } from '../test/authMock';

afterEach(() => {
  vi.unstubAllGlobals();
});

const EMPTY_PAGE = { items: [], total: 0, page: 1, pageSize: 20 };

const WORKBENCH_DATA = {
  month: '2026-12',
  overview: {
    month: '2026-12',
    newCustomersCount: 6,
    followUpCount: 32,
    dealAmountCents: 12950000,
    paymentAmountCents: 6750000,
    receivableBalanceCents: 29080000,
    overdueAmountCents: 6500000,
    expenseAmountCents: 476000,
    netContributionCents: 6274000,
  },
  reminders: {
    todayFollowUps: [],
    overdueFollowUps: [],
    upcomingPayments: [],
    overduePayments: [],
    pendingReimbursements: { totalCents: 0, items: [] },
  },
};

const EMPTY_EXPENSES = {
  ...EMPTY_PAGE,
  summary: {
    totalCents: 0,
    attributedCents: 0,
    unattributedCents: 0,
    pendingReimbursementCents: 0,
    totalCount: 0,
  },
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

function mockAuthenticated() {
  return mockFetch((request) => {
    if (request.url === '/api/auth/me') {
      return authSuccess();
    }
    if (request.url.startsWith('/api/workbench')) {
      return { body: { ok: true, data: WORKBENCH_DATA } };
    }
    if (request.url.startsWith('/api/expenses')) {
      return { body: { ok: true, data: EMPTY_EXPENSES } };
    }
    if (request.url.startsWith('/api/materials')) {
      return { body: { ok: true, data: EMPTY_PAGE } };
    }
    if (request.url === '/api/customers/options' || request.url === '/api/deals/options') {
      return { body: { ok: true, data: [] } };
    }
    if (request.url.startsWith('/api/customers')) {
      return { body: { ok: true, data: EMPTY_PAGE } };
    }
    if (request.url.startsWith('/api/deals/customers')) {
      return { body: { ok: true, data: EMPTY_PAGE } };
    }
    if (request.url === '/api/tags') {
      return { body: { ok: true, data: [] } };
    }
    throw new Error(`未预期的请求: ${request.method} ${request.url}`);
  });
}

describe('应用外壳与页面路由', () => {
  it('访问 / 到达工作台首页并展示待办、本月概览与快捷入口', async () => {
    mockAuthenticated();
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: '工作台' })).toBeInTheDocument();
    expect(await screen.findByText('待办与提醒')).toBeInTheDocument();
    expect(screen.getByText('今日待跟进')).toBeInTheDocument();
    expect(screen.getByText('已逾期回款')).toBeInTheDocument();
    expect(screen.getByText('本月概览')).toBeInTheDocument();
    expect(screen.getByText('6 位')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '写跟进' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上传资料' })).toBeInTheDocument();
    expect(
      screen.queryByText('当前为占位页面，业务功能将在后续会话实现。'),
    ).not.toBeInTheDocument();
  });

  it('访问 /expenses 到达费用管理页面并展示筛选、汇总与空状态', async () => {
    mockAuthenticated();
    renderAt('/expenses');
    expect(await screen.findByRole('heading', { level: 1, name: '费用' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新增费用' })).toBeInTheDocument();
    expect(await screen.findByText('费用总额（元）')).toBeInTheDocument();
    expect(await screen.findByText('暂无费用记录')).toBeInTheDocument();
    expect(
      screen.queryByText('当前为占位页面，业务功能将在后续会话实现。'),
    ).not.toBeInTheDocument();
  });

  it('访问 /materials 到达资料中心并展示上传区域与空状态', async () => {
    mockAuthenticated();
    renderAt('/materials');
    expect(await screen.findByRole('heading', { level: 1, name: '资料中心' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上传资料' })).toBeInTheDocument();
    expect(screen.getByText('点击选择文件，或将文件拖拽到此处')).toBeInTheDocument();
    expect(await screen.findByText('暂无资料')).toBeInTheDocument();
  });

  it('访问 /deals 到达已实现的成交与回款页面', async () => {
    mockAuthenticated();
    renderAt('/deals');
    expect(
      await screen.findByRole('heading', { level: 1, name: '成交与回款' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('当前为占位页面，业务功能将在后续会话实现。'),
    ).not.toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: '成交客户' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: '主导航' })).toBeInTheDocument();
  });

  it('访问 /customers 到达客户列表页并展示空状态', async () => {
    mockAuthenticated();
    renderAt('/customers');
    expect(await screen.findByRole('heading', { level: 1, name: '客户' })).toBeInTheDocument();
    expect(await screen.findByText('暂无客户')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '新建客户' }).length).toBeGreaterThan(0);
  });

  it('六个一级导航入口全部渲染在当前模块高亮的菜单中', async () => {
    mockAuthenticated();
    renderAt('/deals');
    await screen.findByRole('heading', { level: 1, name: '成交与回款' });
    const desktopNav = screen.getByRole('navigation', { name: '主导航' });
    for (const item of ['工作总览', '客户管理', '成交回款', '费用管理', '资料中心', '数据统计']) {
      expect(withinNav(desktopNav, item)).toBeInTheDocument();
    }
    const labels = Array.from(desktopNav.querySelectorAll<HTMLElement>('[role="menuitem"]')).map(
      (item) => item.textContent?.trim() ?? '',
    );
    expect(labels.every((label) => label.length === 4 || label.length === 5)).toBe(true);
    expect(withinNav(desktopNav, '成交回款')).toHaveClass('ant-menu-item-selected');
    expect(withinNav(desktopNav, '工作总览')).not.toHaveClass('ant-menu-item-selected');
  });

  it('点击一级导航可切换到对应页面并更新高亮', async () => {
    const user = userEvent.setup();
    mockAuthenticated();
    renderAt('/');
    await screen.findByRole('heading', { level: 1, name: '工作台' });
    const desktopNav = screen.getByRole('navigation', { name: '主导航' });
    await user.click(withinNav(desktopNav, '客户管理'));
    expect(screen.getByRole('heading', { level: 1, name: '客户' })).toBeInTheDocument();
    expect(withinNav(desktopNav, '客户管理')).toHaveClass('ant-menu-item-selected');
  });

  it('未知路径显示 404 提示并可返回工作台', async () => {
    const user = userEvent.setup();
    mockAuthenticated();
    renderAt('/not-exists');
    expect(await screen.findByText('页面不存在或已被移除')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '返回工作台' }));
    expect(screen.getByRole('heading', { level: 1, name: '工作台' })).toBeInTheDocument();
  });
});

function withinNav(nav: HTMLElement, label: string): HTMLElement {
  const items = Array.from(nav.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  const found = items.find((item) => item.textContent?.trim() === label);
  if (found === undefined) {
    throw new Error(`未找到导航项: ${label}`);
  }
  return found;
}
