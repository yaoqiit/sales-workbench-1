import { Button, Card, Input, Radio, Table, Tag, type TableProps } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type {
  ContributionPeriod,
  CustomerContributionRankingData,
  CustomerContributionRankingItem,
  CustomerStageDistributionData,
  CustomerStageDistributionItem,
  ExpenseCategoryBreakdownData,
  ExpenseCategoryBreakdownItem,
  MonthlyOverviewData,
  PaymentDueBucketData,
  PaymentDueSummaryData,
  PaymentPlanReminderData,
  StatsReportData,
} from '../../shared/api';
import { addDays, todayInTimeZone } from '../../shared/date';
import {
  CUSTOMER_STAGE_LABELS,
  CUSTOMER_STAGE_TAG_COLORS,
  EXPENSE_CATEGORY_LABELS,
} from '../../shared/labels';
import { ApiClientError, statsApi } from '../api';
import { EmptyState, ErrorState, LoadingState, PageContainer } from '../components';
import { formatAmount, formatDateOnly } from '../format';

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function getCurrentMonth(): string {
  return todayInTimeZone(new Date()).slice(0, 7);
}

function shiftMonth(month: string, delta: number): string {
  const [yearText, monthText] = month.split('-');
  const year = Number(yearText);
  const monthNumber = Number(monthText);
  const total = year * 12 + (monthNumber - 1) + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (((total % 12) + 12) % 12) + 1;
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`;
}

function formatPercent(part: number, total: number): string {
  if (total <= 0) {
    return '0.0%';
  }
  return `${((part / total) * 100).toFixed(1)}%`;
}

function formatDueHint(item: PaymentPlanReminderData): string {
  if (item.overdueDays > 0) {
    return `逾期 ${item.overdueDays} 天`;
  }
  if (item.daysUntilDue === 0) {
    return '今天到期';
  }
  return `${item.daysUntilDue} 天后到期`;
}

interface MetricItemProps {
  label: string;
  value: string;
  hint: string;
  negative?: boolean;
}

function MetricItem({ label, value, hint, negative = false }: MetricItemProps) {
  return (
    <div className="stats-metric-item">
      <div className="stats-metric-label">{label}</div>
      <div
        className={
          negative ? 'stats-metric-value stats-metric-value--negative' : 'stats-metric-value'
        }
      >
        {value}
      </div>
      <div className="stats-metric-hint">{hint}</div>
    </div>
  );
}

function OverviewSection({ overview }: { overview: MonthlyOverviewData }) {
  return (
    <section aria-labelledby="stats-overview-title">
      <Card className="ui-card">
        <div className="stats-card-header">
          <h2 id="stats-overview-title" className="stats-section-title">
            当月指标
          </h2>
          <span className="stats-section-extra">统计月份：{overview.month}</span>
        </div>
        <div className="stats-metric-grid">
          <MetricItem
            label="新增客户"
            value={`${overview.newCustomersCount} 位`}
            hint="当月创建且未归档"
          />
          <MetricItem
            label="跟进次数"
            value={`${overview.followUpCount} 次`}
            hint="当月跟进记录（不含归档客户）"
          />
          <MetricItem
            label="成交金额（元）"
            value={formatAmount(overview.dealAmountCents)}
            hint="成交日期在当月且状态为生效"
          />
          <MetricItem
            label="回款金额（元）"
            value={formatAmount(overview.paymentAmountCents)}
            hint="回款日期在当月且状态为生效"
          />
          <MetricItem
            label="费用总额（元）"
            value={formatAmount(overview.expenseAmountCents)}
            hint="费用日期在当月且状态为生效（首页口径：销售费用）"
          />
          <MetricItem
            label="净贡献（参考，非利润）"
            value={formatAmount(overview.netContributionCents)}
            hint="当月回款金额 − 当月费用总额"
            negative={overview.netContributionCents < 0}
          />
          <MetricItem
            label="当前应收余额（元）"
            value={formatAmount(overview.receivableBalanceCents)}
            hint="实时快照：全部生效成交单未收金额合计"
          />
          <MetricItem
            label="当前逾期金额（元）"
            value={formatAmount(overview.overdueAmountCents)}
            hint="实时快照：到期日早于今天且未结清的未收金额合计"
          />
        </div>
        <p className="stats-footnote">
          口径说明：与首页本月概览使用同一统计口径。成交金额按成交日期、回款金额按回款日期、费用按费用日期归属月份；新增客户不含已归档客户，跟进次数不含归档客户。净贡献（参考）=
          当月回款金额 −
          当月费用总额（销售费用），仅作个人复盘参考，非利润（未扣除产品成本、税费及佣金）。当前应收余额与当前逾期金额为实时快照，不随统计月份变化。
        </p>
      </Card>
    </section>
  );
}

function StageDistributionSection({ data }: { data: CustomerStageDistributionData }) {
  const columns: NonNullable<TableProps<CustomerStageDistributionItem>['columns']> = [
    {
      title: '客户阶段',
      dataIndex: 'stage',
      key: 'stage',
      render: (stage: CustomerStageDistributionItem['stage']) => (
        <Tag color={CUSTOMER_STAGE_TAG_COLORS[stage]}>{CUSTOMER_STAGE_LABELS[stage]}</Tag>
      ),
    },
    {
      title: '客户数（位）',
      dataIndex: 'count',
      key: 'count',
      width: 110,
      align: 'right',
    },
    {
      title: '占比',
      key: 'ratio',
      width: 100,
      align: 'right',
      render: (_value, record) => formatPercent(record.count, data.total),
    },
  ];

  return (
    <section aria-labelledby="stats-stages-title">
      <Card className="ui-card">
        <div className="stats-card-header">
          <h2 id="stats-stages-title" className="stats-section-title">
            客户阶段分布
          </h2>
          <span className="stats-section-extra">当前快照 · 不含已归档客户</span>
        </div>
        {data.total === 0 ? (
          <EmptyState
            title="暂无客户数据"
            description="新建客户后，将在此展示各阶段客户数与占比（不含已归档客户）。"
          />
        ) : (
          <>
            <Table<CustomerStageDistributionItem>
              rowKey="stage"
              size="small"
              pagination={false}
              dataSource={data.items}
              columns={columns}
            />
            <p className="stats-total-line">
              合计：{data.total} 位客户（未归档客户总数），占比{' '}
              {formatPercent(data.total, data.total)}
            </p>
            <p className="stats-footnote">
              占比 = 该阶段客户数 ÷ 未归档客户总数；已归档客户不计入。
            </p>
          </>
        )}
      </Card>
    </section>
  );
}

function ExpenseCategorySection({ data }: { data: ExpenseCategoryBreakdownData }) {
  const columns: NonNullable<TableProps<ExpenseCategoryBreakdownItem>['columns']> = [
    {
      title: '费用类别',
      dataIndex: 'category',
      key: 'category',
      render: (category: ExpenseCategoryBreakdownItem['category']) =>
        EXPENSE_CATEGORY_LABELS[category],
    },
    {
      title: '金额（元）',
      dataIndex: 'amountCents',
      key: 'amountCents',
      width: 130,
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
    {
      title: '占比',
      key: 'ratio',
      width: 100,
      align: 'right',
      render: (_value, record) => formatPercent(record.amountCents, data.totalCents),
    },
  ];

  return (
    <section aria-labelledby="stats-expense-title">
      <Card className="ui-card">
        <div className="stats-card-header">
          <h2 id="stats-expense-title" className="stats-section-title">
            费用类别构成
          </h2>
          <span className="stats-section-extra">统计月份：{data.month}</span>
        </div>
        {data.totalCents === 0 ? (
          <EmptyState
            title="当月暂无费用"
            description="所选月份暂无生效费用记录，登记费用后将在此展示类别金额与占比。"
          />
        ) : (
          <>
            <Table<ExpenseCategoryBreakdownItem>
              rowKey="category"
              size="small"
              pagination={false}
              dataSource={data.items}
              columns={columns}
            />
            <p className="stats-total-line">
              合计：{formatAmount(data.totalCents)} 元（等于当月费用总额）
            </p>
            <p className="stats-footnote">
              按费用日期归属月份，仅统计生效费用，已作废费用不计入；各类别合计与当月指标中的费用总额一致。
            </p>
          </>
        )}
      </Card>
    </section>
  );
}

interface ContributionRankingSectionProps {
  data: CustomerContributionRankingData;
  month: string;
  onPeriodChange(period: ContributionPeriod): void;
}

function ContributionRankingSection({
  data,
  month,
  onPeriodChange,
}: ContributionRankingSectionProps) {
  const isAll = data.period === 'all';
  const totalPaidCents = data.items.reduce((sum, item) => sum + item.paidCents, 0);
  const totalExpenseCents = data.items.reduce((sum, item) => sum + item.associatedExpenseCents, 0);
  const totalNetCents = data.items.reduce((sum, item) => sum + item.netContributionCents, 0);
  const paidLabel = isAll ? '累计回款' : '当月回款';
  const expenseLabel = isAll ? '关联费用' : '当月关联费用';
  const netLabel = isAll ? '净贡献（参考）' : '当月净贡献（参考）';

  const columns: NonNullable<TableProps<CustomerContributionRankingItem>['columns']> = [
    {
      title: '排名',
      key: 'rank',
      width: 64,
      align: 'center',
      render: (_value, _record, index) => index + 1,
    },
    {
      title: '客户名称',
      dataIndex: 'customerName',
      key: 'customerName',
      render: (value: string, record) => (
        <Link to={`/customers/${record.customerId}?tab=deals`}>{value}</Link>
      ),
    },
    {
      title: `${paidLabel}（元）`,
      dataIndex: 'paidCents',
      key: 'paidCents',
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
    {
      title: `${expenseLabel}（元）`,
      dataIndex: 'associatedExpenseCents',
      key: 'associatedExpenseCents',
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
    {
      title: isAll ? '净贡献（参考，非利润，元）' : '当月净贡献（参考，非利润，元）',
      dataIndex: 'netContributionCents',
      key: 'netContributionCents',
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
  ];

  return (
    <section aria-labelledby="stats-contribution-title">
      <Card className="ui-card">
        <div className="stats-card-header">
          <h2 id="stats-contribution-title" className="stats-section-title">
            已成交客户贡献排行
          </h2>
          <div className="stats-card-controls">
            <span className="stats-section-extra">
              统计周期：{isAll ? '全部周期' : `${month}（按月份）`}
            </span>
            <Radio.Group
              value={data.period}
              optionType="button"
              buttonStyle="solid"
              onChange={(event) => {
                onPeriodChange(event.target.value === 'month' ? 'month' : 'all');
              }}
            >
              <Radio.Button value="all">全部周期</Radio.Button>
              <Radio.Button value="month">按月份</Radio.Button>
            </Radio.Group>
          </div>
        </div>
        {data.items.length === 0 ? (
          <EmptyState
            title={isAll ? '暂无已成交客户' : '当月暂无客户贡献数据'}
            description={
              isAll
                ? '客户产生生效成交单后，将在此按客户展示累计回款、关联费用与净贡献排行。'
                : '所选月份没有已成交客户的回款或关联费用记录。'
            }
          />
        ) : (
          <>
            <div className="ui-table-scroll">
              <Table<CustomerContributionRankingItem>
                rowKey="customerId"
                size="small"
                pagination={false}
                dataSource={data.items}
                columns={columns}
                scroll={{ x: 720 }}
              />
            </div>
            <p className="stats-total-line">
              合计：{paidLabel} {formatAmount(totalPaidCents)} 元 / {expenseLabel}{' '}
              {formatAmount(totalExpenseCents)} 元 / {netLabel} {formatAmount(totalNetCents)} 元
            </p>
          </>
        )}
        <p className="stats-footnote">
          {isAll
            ? '口径说明：累计回款 = 客户名下全部生效回款合计；关联费用 = 明确关联到该客户或其成交单的生效费用合计，未关联客户的公共费用不计入任何客户；净贡献（参考）= 累计回款 − 关联费用，非利润，仅作个人复盘参考（未扣除产品成本、税费及佣金）。'
            : `口径说明：当月回款 = 回款日期在 ${month} 的生效回款；当月关联费用 = 费用日期在 ${month} 且关联到该客户或其成交单的生效费用，未关联客户的公共费用不计入任何客户；当月净贡献（参考）= 当月回款 − 当月关联费用，非利润，仅作个人复盘参考（未扣除产品成本、税费及佣金）。按月份仅列出当月有回款或关联费用的已成交客户。`}
        </p>
      </Card>
    </section>
  );
}

function PaymentDueSection({ data }: { data: PaymentDueSummaryData }) {
  const totalCount = data.overdue.count + data.dueIn7Days.count + data.dueIn8To30Days.count;
  const buckets: Array<{
    key: string;
    title: string;
    range: string;
    bucket: PaymentDueBucketData;
    emptyText: string;
  }> = [
    {
      key: 'overdue',
      title: '已逾期',
      range: `到期日早于 ${data.today}`,
      bucket: data.overdue,
      emptyText: '暂无已逾期回款计划',
    },
    {
      key: 'dueIn7Days',
      title: '近 7 天到期',
      range: `到期日 ${data.today} 至 ${addDays(data.today, 7)}`,
      bucket: data.dueIn7Days,
      emptyText: '近 7 天暂无到期回款计划',
    },
    {
      key: 'dueIn8To30Days',
      title: '未来 30 天到期',
      range: `第 8～30 天：到期日 ${addDays(data.today, 8)} 至 ${addDays(data.today, 30)}`,
      bucket: data.dueIn8To30Days,
      emptyText: '未来 30 天暂无到期回款计划',
    },
  ];

  const columns: NonNullable<TableProps<PaymentPlanReminderData>['columns']> = [
    {
      title: '客户名称',
      dataIndex: 'customerName',
      key: 'customerName',
      width: 150,
      render: (value: string, record) => (
        <Link to={`/customers/${record.customerId}?tab=deals`}>{value}</Link>
      ),
    },
    {
      title: '成交单',
      dataIndex: 'dealName',
      key: 'dealName',
      width: 170,
      render: (value: string, record) => <Link to={`/deals/${record.dealId}`}>{value}</Link>,
    },
    { title: '期次', dataIndex: 'planName', key: 'planName', width: 110 },
    {
      title: '到期日',
      dataIndex: 'dueDate',
      key: 'dueDate',
      width: 120,
      render: (value: string) => formatDateOnly(value),
    },
    {
      title: '未收金额（元）',
      dataIndex: 'outstandingCents',
      key: 'outstandingCents',
      width: 130,
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
    {
      title: '到期提示',
      key: 'dueHint',
      width: 120,
      render: (_value, record) => formatDueHint(record),
    },
  ];

  return (
    <section aria-labelledby="stats-due-title">
      <Card className="ui-card">
        <div className="stats-card-header">
          <h2 id="stats-due-title" className="stats-section-title">
            回款到期汇总
          </h2>
          <span className="stats-section-extra">
            截至 {data.today} · 实时快照，不随统计月份变化
          </span>
        </div>
        {totalCount === 0 ? (
          <EmptyState
            title="暂无待回款计划"
            description="生效成交单的回款计划尚未结清时，将在此按已逾期、近 7 天到期、未来 30 天到期汇总并展示明细。"
          />
        ) : (
          <>
            <div className="stats-due-grid">
              {buckets.map(({ key, title, range, bucket }) => (
                <div key={key} className="stats-due-card">
                  <div className="stats-due-label">{title}</div>
                  <div className="stats-due-amount">{formatAmount(bucket.amountCents)} 元</div>
                  <div className="stats-due-count">共 {bucket.count} 笔计划</div>
                  <div className="stats-due-range">{range}</div>
                </div>
              ))}
            </div>
            {buckets.map(({ key, title, bucket, emptyText }) => (
              <div key={key} className="stats-due-section">
                <h3 className="stats-subsection-title">
                  {title}明细（{bucket.count} 笔）
                </h3>
                {bucket.items.length === 0 ? (
                  <p className="stats-inline-empty">{emptyText}</p>
                ) : (
                  <div className="ui-table-scroll">
                    <Table<PaymentPlanReminderData>
                      rowKey={(record) => `${record.dealId}-${record.planId}`}
                      size="small"
                      pagination={false}
                      dataSource={bucket.items}
                      columns={columns}
                      scroll={{ x: 800 }}
                    />
                  </div>
                )}
              </div>
            ))}
          </>
        )}
        <p className="stats-footnote">
          口径说明：仅统计生效成交单下未结清回款计划的未收金额，已作废成交单与已结清计划不计入。已逾期
          = 到期日早于今天；近 7 天到期 = 今天至今天 + 7 天（含边界）；未来 30 天到期 = 第 8～30
          天（今天 + 8 至今天 + 30），三档互不重叠。本区块为实时快照，与首页回款提醒使用同一口径。
        </p>
      </Card>
    </section>
  );
}

export function StatsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const searchKey = searchParams.toString();
  const currentMonth = getCurrentMonth();
  const { month, period } = useMemo(() => {
    const params = new URLSearchParams(searchKey);
    const monthParam = params.get('month');
    const resolvedMonth =
      monthParam !== null && MONTH_PATTERN.test(monthParam) ? monthParam : getCurrentMonth();
    const resolvedPeriod: ContributionPeriod = params.get('period') === 'month' ? 'month' : 'all';
    return { month: resolvedMonth, period: resolvedPeriod };
  }, [searchKey]);

  const [reloadKey, setReloadKey] = useState(0);
  const requestKey = `${month}|${period}|${reloadKey}`;
  const [result, setResult] = useState<{
    key: string;
    data: StatsReportData | null;
    error: string | null;
  }>({ key: '', data: null, error: null });

  useEffect(() => {
    let cancelled = false;
    statsApi
      .report({ month, period })
      .then((data) => {
        if (!cancelled) {
          setResult({ key: requestKey, data, error: null });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setResult({
            key: requestKey,
            data: null,
            error: error instanceof ApiClientError ? error.message : '加载统计数据失败，请稍后重试',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [month, period, requestKey]);

  const updateParams = useCallback(
    (patch: Record<string, string | undefined>) => {
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(patch)) {
          if (value === undefined || value === '') {
            next.delete(key);
          } else {
            next.set(key, value);
          }
        }
        return next;
      });
    },
    [setSearchParams],
  );

  const handleMonthChange = useCallback(
    (nextMonth: string) => {
      if (!MONTH_PATTERN.test(nextMonth)) {
        return;
      }
      updateParams({ month: nextMonth });
    },
    [updateParams],
  );

  const handlePeriodChange = useCallback(
    (nextPeriod: ContributionPeriod) => {
      updateParams({ period: nextPeriod === 'all' ? undefined : nextPeriod });
    },
    [updateParams],
  );

  const loading = result.key !== requestKey;
  const data = loading ? null : result.data;
  const errorMessage = loading ? null : result.error;

  return (
    <PageContainer>
      <div className="ui-page-header">
        <div className="ui-page-heading">
          <h1 className="ui-page-title">统计</h1>
          <p className="ui-page-desc">
            按月复盘当月指标、客户阶段、费用类别构成、已成交客户贡献排行与回款到期情况。
          </p>
        </div>
      </div>

      <Card className="ui-card">
        <div className="stats-toolbar">
          <div className="ui-actions">
            <Button onClick={() => handleMonthChange(shiftMonth(month, -1))}>上个月</Button>
            <Input
              className="stats-month-input"
              type="month"
              aria-label="统计月份"
              value={month}
              onChange={(event) => handleMonthChange(event.target.value)}
            />
            <Button onClick={() => handleMonthChange(shiftMonth(month, 1))}>下个月</Button>
            <Button
              type="link"
              disabled={month === currentMonth}
              onClick={() => handleMonthChange(currentMonth)}
            >
              回到本月
            </Button>
          </div>
          <span className="stats-toolbar-current">统计月份：{month}</span>
        </div>
      </Card>

      {loading && (
        <Card className="ui-card">
          <LoadingState tip="正在加载统计数据" />
        </Card>
      )}

      {!loading && errorMessage !== null && (
        <Card className="ui-card">
          <ErrorState
            title="无法加载统计数据"
            message={errorMessage}
            onRetry={() => setReloadKey((value) => value + 1)}
          />
        </Card>
      )}

      {!loading && data !== null && (
        <>
          <OverviewSection overview={data.overview} />
          <div className="stats-two-column">
            <StageDistributionSection data={data.customerStages} />
            <ExpenseCategorySection data={data.expenseCategories} />
          </div>
          <ContributionRankingSection
            data={data.customerContributions}
            month={data.month}
            onPeriodChange={handlePeriodChange}
          />
          <PaymentDueSection data={data.paymentDue} />
        </>
      )}
    </PageContainer>
  );
}
