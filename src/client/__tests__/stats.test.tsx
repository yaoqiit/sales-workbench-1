// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContributionPeriod, StatsReportData } from '../../shared/api';
import App from '../App';
import { authSuccess, mockFetch, type MockRequest } from '../test/authMock';
import { okBody } from '../test/customers';

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

function createBaseReport(): StatsReportData {
  return {
    month: '2026-12',
    overview: {
      month: '2026-12',
      newCustomersCount: 2,
      followUpCount: 4,
      dealAmountCents: 20_000_000,
      paymentAmountCents: 15_000_000,
      receivableBalanceCents: 13_000_000,
      overdueAmountCents: 3_000_000,
      expenseAmountCents: 1_000_000,
      netContributionCents: 14_000_000,
    },
    customerStages: {
      total: 6,
      items: [
        { stage: 'potential', count: 2 },
        { stage: 'following', count: 1 },
        { stage: 'won', count: 2 },
        { stage: 'paused', count: 1 },
        { stage: 'lost', count: 0 },
      ],
    },
    expenseCategories: {
      month: '2026-12',
      totalCents: 1_000_000,
      items: [
        { category: 'business_entertainment', amountCents: 500_000 },
        { category: 'travel', amountCents: 300_000 },
        { category: 'gift', amountCents: 200_000 },
        { category: 'sample', amountCents: 0 },
        { category: 'promotion', amountCents: 0 },
        { category: 'office_communication', amountCents: 0 },
        { category: 'other', amountCents: 0 },
      ],
    },
    customerContributions: {
      period: 'all',
      month: null,
      items: [
        {
          customerId: 1,
          customerName: 'A客户',
          paidCents: 10_000_000,
          associatedExpenseCents: 500_000,
          netContributionCents: 9_500_000,
        },
        {
          customerId: 2,
          customerName: 'B客户',
          paidCents: 5_000_000,
          associatedExpenseCents: 500_000,
          netContributionCents: 4_500_000,
        },
      ],
    },
    paymentDue: {
      today: '2026-12-18',
      overdue: {
        amountCents: 3_000_000,
        count: 1,
        items: [
          {
            planId: 11,
            planIndex: 1,
            planName: '第 1 期',
            dealId: 21,
            dealName: 'A成交单',
            customerId: 1,
            customerName: 'A客户',
            dueDate: '2026-12-10',
            outstandingCents: 3_000_000,
            overdueDays: 8,
            daysUntilDue: -8,
          },
        ],
      },
      dueIn7Days: {
        amountCents: 2_000_000,
        count: 1,
        items: [
          {
            planId: 12,
            planIndex: 2,
            planName: '尾款',
            dealId: 21,
            dealName: 'A成交单',
            customerId: 1,
            customerName: 'A客户',
            dueDate: '2026-12-25',
            outstandingCents: 2_000_000,
            overdueDays: 0,
            daysUntilDue: 7,
          },
        ],
      },
      dueIn8To30Days: {
        amountCents: 1_000_000,
        count: 1,
        items: [
          {
            planId: 13,
            planIndex: 3,
            planName: '第 3 期',
            dealId: 22,
            dealName: 'B成交单',
            customerId: 2,
            customerName: 'B客户',
            dueDate: '2027-01-05',
            outstandingCents: 1_000_000,
            overdueDays: 0,
            daysUntilDue: 18,
          },
        ],
      },
    },
  };
}

const BASE_REPORT = createBaseReport();

function reportFor(month: string, period: ContributionPeriod): StatsReportData {
  if (month === '2026-12') {
    return {
      ...BASE_REPORT,
      customerContributions:
        period === 'month'
          ? {
              period: 'month',
              month,
              items: [
                {
                  customerId: 1,
                  customerName: 'A客户',
                  paidCents: 4_000_000,
                  associatedExpenseCents: 500_000,
                  netContributionCents: 3_500_000,
                },
              ],
            }
          : BASE_REPORT.customerContributions,
    };
  }
  return {
    ...BASE_REPORT,
    month,
    overview: {
      ...BASE_REPORT.overview,
      month,
      newCustomersCount: 1,
      dealAmountCents: 8_000_000,
      paymentAmountCents: 6_000_000,
      expenseAmountCents: 500_000,
      netContributionCents: 5_500_000,
    },
    expenseCategories: {
      ...BASE_REPORT.expenseCategories,
      month,
      totalCents: 500_000,
      items: BASE_REPORT.expenseCategories.items.map((item) => ({
        ...item,
        amountCents: item.category === 'business_entertainment' ? 500_000 : 0,
      })),
    },
    customerContributions:
      period === 'month'
        ? {
            period: 'month',
            month,
            items: [
              {
                customerId: 1,
                customerName: 'A客户',
                paidCents: 3_000_000,
                associatedExpenseCents: 100_000,
                netContributionCents: 2_900_000,
              },
            ],
          }
        : { period: 'all', month: null, items: BASE_REPORT.customerContributions.items },
  };
}

function createEmptyReport(): StatsReportData {
  return {
    month: '2026-12',
    overview: {
      month: '2026-12',
      newCustomersCount: 0,
      followUpCount: 0,
      dealAmountCents: 0,
      paymentAmountCents: 0,
      receivableBalanceCents: 0,
      overdueAmountCents: 0,
      expenseAmountCents: 0,
      netContributionCents: 0,
    },
    customerStages: {
      total: 0,
      items: [
        { stage: 'potential', count: 0 },
        { stage: 'following', count: 0 },
        { stage: 'won', count: 0 },
        { stage: 'paused', count: 0 },
        { stage: 'lost', count: 0 },
      ],
    },
    expenseCategories: {
      month: '2026-12',
      totalCents: 0,
      items: [
        { category: 'business_entertainment', amountCents: 0 },
        { category: 'travel', amountCents: 0 },
        { category: 'gift', amountCents: 0 },
        { category: 'sample', amountCents: 0 },
        { category: 'promotion', amountCents: 0 },
        { category: 'office_communication', amountCents: 0 },
        { category: 'other', amountCents: 0 },
      ],
    },
    customerContributions: { period: 'all', month: null, items: [] },
    paymentDue: {
      today: '2026-12-18',
      overdue: { amountCents: 0, count: 0, items: [] },
      dueIn7Days: { amountCents: 0, count: 0, items: [] },
      dueIn8To30Days: { amountCents: 0, count: 0, items: [] },
    },
  };
}

function mockStats(requests: MockRequest[], empty = false) {
  return mockFetch((request) => {
    requests.push(request);
    if (request.url === '/api/auth/me') {
      return authSuccess();
    }
    if (request.url.startsWith('/api/stats/report')) {
      const url = new URL(request.url, 'http://localhost');
      const month = url.searchParams.get('month') ?? '2026-12';
      const period: ContributionPeriod =
        url.searchParams.get('period') === 'month' ? 'month' : 'all';
      return okBody(empty ? createEmptyReport() : reportFor(month, period));
    }
    throw new Error(`未预期的请求: ${request.method} ${request.url}`);
  });
}

function lastStatsRequest(requests: MockRequest[]): MockRequest | undefined {
  return [...requests].reverse().find((request) => request.url.startsWith('/api/stats/report'));
}

describe('统计与复盘页', () => {
  it('展示当月指标、客户阶段分布、费用类别构成、客户贡献排行与回款到期汇总', async () => {
    const user = userEvent.setup();
    const requests: MockRequest[] = [];
    mockStats(requests);
    renderAt('/stats?month=2026-12');

    expect(await screen.findByRole('heading', { level: 1, name: '统计' })).toBeInTheDocument();
    const overview = await screen.findByRole('region', { name: '当月指标' });
    expect(within(overview).getByText('2 位')).toBeInTheDocument();
    expect(within(overview).getByText('4 次')).toBeInTheDocument();
    expect(within(overview).getByText('200,000.00')).toBeInTheDocument();
    expect(within(overview).getByText('150,000.00')).toBeInTheDocument();
    expect(within(overview).getByText('10,000.00')).toBeInTheDocument();
    expect(within(overview).getByText('140,000.00')).toBeInTheDocument();
    expect(within(overview).getByText('130,000.00')).toBeInTheDocument();
    expect(within(overview).getByText('30,000.00')).toBeInTheDocument();
    expect(within(overview).getByText('净贡献（参考，非利润）')).toBeInTheDocument();
    expect(within(overview).getAllByText(/非利润/).length).toBeGreaterThan(0);

    const stages = screen.getByRole('region', { name: '客户阶段分布' });
    for (const label of ['潜在', '跟进中', '已成交', '暂停', '流失']) {
      expect(within(stages).getByText(label)).toBeInTheDocument();
    }
    expect(within(stages).getAllByText('33.3%')).toHaveLength(2);
    expect(within(stages).getAllByText('16.7%')).toHaveLength(2);
    expect(within(stages).getByText('0.0%')).toBeInTheDocument();
    expect(within(stages).getByText(/合计：6 位客户/)).toBeInTheDocument();
    expect(within(stages).getByText(/占比 100\.0%/)).toBeInTheDocument();

    const expenses = screen.getByRole('region', { name: '费用类别构成' });
    expect(within(expenses).getByText('业务招待')).toBeInTheDocument();
    expect(within(expenses).getByText('差旅交通')).toBeInTheDocument();
    expect(within(expenses).getByText('礼品')).toBeInTheDocument();
    expect(within(expenses).getByText('5,000.00')).toBeInTheDocument();
    expect(within(expenses).getByText('3,000.00')).toBeInTheDocument();
    expect(within(expenses).getByText('2,000.00')).toBeInTheDocument();
    expect(within(expenses).getAllByText('0.00')).toHaveLength(4);
    expect(within(expenses).getAllByText('50.0%')).toHaveLength(1);
    expect(within(expenses).getAllByText('30.0%')).toHaveLength(1);
    expect(within(expenses).getAllByText('20.0%')).toHaveLength(1);
    expect(within(expenses).getAllByText('0.0%')).toHaveLength(4);
    expect(
      within(expenses).getByText(/合计：10,000\.00 元（等于当月费用总额）/),
    ).toBeInTheDocument();

    const ranking = screen.getByRole('region', { name: '已成交客户贡献排行' });
    expect(
      within(ranking).getByRole('columnheader', { name: '累计回款（元）' }),
    ).toBeInTheDocument();
    expect(
      within(ranking).getByRole('columnheader', { name: '关联费用（元）' }),
    ).toBeInTheDocument();
    expect(
      within(ranking).getByRole('columnheader', { name: '净贡献（参考，非利润，元）' }),
    ).toBeInTheDocument();
    expect(within(ranking).getByRole('link', { name: 'A客户' })).toHaveAttribute(
      'href',
      '/customers/1?tab=deals',
    );
    expect(within(ranking).getByText('100,000.00')).toBeInTheDocument();
    expect(within(ranking).getByText('95,000.00')).toBeInTheDocument();
    expect(within(ranking).getAllByText('5,000.00')).toHaveLength(2);
    expect(within(ranking).getByText(/合计：累计回款 150,000\.00 元/)).toBeInTheDocument();
    expect(within(ranking).getAllByText(/非利润/).length).toBeGreaterThan(0);

    const due = screen.getByRole('region', { name: '回款到期汇总' });
    expect(within(due).getByText('已逾期')).toBeInTheDocument();
    expect(within(due).getByText('近 7 天到期')).toBeInTheDocument();
    expect(within(due).getByText('未来 30 天到期')).toBeInTheDocument();
    expect(within(due).getByText('30,000.00 元')).toBeInTheDocument();
    expect(within(due).getByText('20,000.00 元')).toBeInTheDocument();
    expect(within(due).getByText('10,000.00 元')).toBeInTheDocument();
    expect(within(due).getAllByText('共 1 笔计划')).toHaveLength(3);
    expect(within(due).getByText('到期日早于 2026-12-18')).toBeInTheDocument();
    expect(within(due).getByText('到期日 2026-12-18 至 2026-12-25')).toBeInTheDocument();
    expect(
      within(due).getByText('第 8～30 天：到期日 2026-12-26 至 2027-01-17'),
    ).toBeInTheDocument();
    expect(within(due).getByText('已逾期明细（1 笔）')).toBeInTheDocument();
    expect(within(due).getByText('近 7 天到期明细（1 笔）')).toBeInTheDocument();
    expect(within(due).getByText('未来 30 天到期明细（1 笔）')).toBeInTheDocument();
    expect(within(due).getByText('逾期 8 天')).toBeInTheDocument();
    expect(within(due).getByText('7 天后到期')).toBeInTheDocument();
    expect(within(due).getByText('18 天后到期')).toBeInTheDocument();
    expect(within(due).getAllByRole('link', { name: 'A成交单' })).toHaveLength(2);
    expect(within(due).getAllByRole('link', { name: 'A成交单' })[0]).toHaveAttribute(
      'href',
      '/deals/21',
    );
    expect(within(due).getByRole('link', { name: 'B成交单' })).toHaveAttribute('href', '/deals/22');
    expect(within(due).getByRole('link', { name: 'B客户' })).toHaveAttribute(
      'href',
      '/customers/2?tab=deals',
    );

    const initialRequest = lastStatsRequest(requests);
    if (initialRequest === undefined) {
      throw new Error('未发送统计请求');
    }
    const initialUrl = new URL(initialRequest.url, 'http://localhost');
    expect(initialUrl.searchParams.get('month')).toBe('2026-12');
    expect(initialUrl.searchParams.get('period')).toBe('all');

    await user.click(screen.getByRole('button', { name: '上个月' }));
    const novemberOverview = await screen.findByRole('region', { name: '当月指标' });
    expect(within(novemberOverview).getByText('统计月份：2026-11')).toBeInTheDocument();
    expect(within(novemberOverview).getByText('1 位')).toBeInTheDocument();
    expect(within(novemberOverview).getByText('80,000.00')).toBeInTheDocument();
    expect(screen.getAllByText('统计月份：2026-11').length).toBeGreaterThan(0);
    const novemberRequest = lastStatsRequest(requests);
    if (novemberRequest === undefined) {
      throw new Error('未发送上月统计请求');
    }
    expect(new URL(novemberRequest.url, 'http://localhost').searchParams.get('month')).toBe(
      '2026-11',
    );

    await user.click(screen.getByRole('button', { name: '下个月' }));
    const decemberOverview = await screen.findByRole('region', { name: '当月指标' });
    await within(decemberOverview).findByText('200,000.00');
    expect(screen.getAllByText('统计月份：2026-12').length).toBeGreaterThan(0);

    await user.click(screen.getByText('按月份'));
    const monthPaidHeader = await screen.findByRole('columnheader', { name: '当月回款（元）' });
    expect(monthPaidHeader).toBeInTheDocument();
    const monthRanking = screen.getByRole('region', { name: '已成交客户贡献排行' });
    expect(
      within(monthRanking).getByRole('columnheader', { name: '当月净贡献（参考，非利润，元）' }),
    ).toBeInTheDocument();
    expect(within(monthRanking).getByText('40,000.00')).toBeInTheDocument();
    expect(within(monthRanking).getByText('35,000.00')).toBeInTheDocument();
    expect(within(monthRanking).getByText('统计周期：2026-12（按月份）')).toBeInTheDocument();
    const monthRequest = lastStatsRequest(requests);
    if (monthRequest === undefined) {
      throw new Error('未发送按月份统计请求');
    }
    const monthUrl = new URL(monthRequest.url, 'http://localhost');
    expect(monthUrl.searchParams.get('month')).toBe('2026-12');
    expect(monthUrl.searchParams.get('period')).toBe('month');
  });

  it('数据为空时各区块显示空状态并保留非利润提示', async () => {
    const requests: MockRequest[] = [];
    mockStats(requests, true);
    renderAt('/stats?month=2026-12');

    expect(await screen.findByText('暂无客户数据')).toBeInTheDocument();
    expect(screen.getByText('当月暂无费用')).toBeInTheDocument();
    expect(screen.getByText('暂无已成交客户')).toBeInTheDocument();
    expect(screen.getByText('暂无待回款计划')).toBeInTheDocument();

    const overview = screen.getByRole('region', { name: '当月指标' });
    expect(within(overview).getByText('0 位')).toBeInTheDocument();
    expect(within(overview).getByText('0 次')).toBeInTheDocument();
    expect(within(overview).getByText('净贡献（参考，非利润）')).toBeInTheDocument();
    expect(within(overview).getAllByText('0.00').length).toBeGreaterThanOrEqual(4);
    expect(within(overview).getAllByText(/非利润/).length).toBeGreaterThan(0);
  });

  it('加载失败展示异常态并可重试', async () => {
    let shouldFail = true;
    const requests: MockRequest[] = [];
    mockFetch((request) => {
      requests.push(request);
      if (request.url === '/api/auth/me') {
        return authSuccess();
      }
      if (request.url.startsWith('/api/stats/report')) {
        if (shouldFail) {
          shouldFail = false;
          return {
            status: 500,
            body: { ok: false, error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' } },
          };
        }
        return okBody(BASE_REPORT);
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/stats?month=2026-12');

    expect(await screen.findByText('无法加载统计数据')).toBeInTheDocument();
    expect(screen.getByText('服务器内部错误')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /重\s*试/ }));
    expect(await screen.findByRole('region', { name: '当月指标' })).toBeInTheDocument();
    expect(requests.filter((request) => request.url.startsWith('/api/stats/report'))).toHaveLength(
      2,
    );
  });
});
