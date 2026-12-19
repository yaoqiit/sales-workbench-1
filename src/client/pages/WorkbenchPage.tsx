import { Alert, Button, Card, Input, Tag } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type {
  ExpenseListItem,
  FollowUpReminderItem,
  PaymentPlanReminderData,
  PendingReimbursementItem,
  WorkbenchData,
} from '../../shared/api';
import { todayInTimeZone } from '../../shared/date';
import {
  CUSTOMER_INTENTION_LABELS,
  CUSTOMER_STAGE_LABELS,
  CUSTOMER_STAGE_TAG_COLORS,
  EXPENSE_CATEGORY_LABELS,
  REIMBURSEMENT_STATUS_LABELS,
} from '../../shared/labels';
import { ApiClientError, workbenchApi } from '../api';
import {
  CustomerFormModal,
  EmptyState,
  ErrorState,
  ExpenseFormModal,
  FollowUpFormModal,
  LoadingState,
  PageContainer,
  PaymentFormModal,
} from '../components';
import { formatAmount, formatDateOnly, formatDateTime } from '../format';
import './workbench.css';

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function getCurrentMonth(): string {
  return todayInTimeZone(new Date()).slice(0, 7);
}

function getCurrentDateLabel(): string {
  return todayInTimeZone(new Date());
}

interface FollowUpModalState {
  open: boolean;
  customerId?: number;
  customerName?: string;
}

interface PaymentModalState {
  open: boolean;
  initialDealId?: number;
}

interface ExpenseModalState {
  open: boolean;
  expense: ExpenseListItem | null;
}

const CLOSED_FOLLOW_UP_MODAL: FollowUpModalState = { open: false };
const CLOSED_PAYMENT_MODAL: PaymentModalState = { open: false };
const CLOSED_EXPENSE_MODAL: ExpenseModalState = { open: false, expense: null };

interface FollowUpReminderCardProps {
  title: string;
  items: FollowUpReminderItem[];
  emptyTitle: string;
  emptyDescription: string;
  overdue?: boolean;
  onWrite(customerId: number, customerName: string): void;
}

function FollowUpReminderCard({
  title,
  items,
  emptyTitle,
  emptyDescription,
  overdue = false,
  onWrite,
}: FollowUpReminderCardProps) {
  return (
    <Card
      className="ui-card workbench-card"
      title={
        <span className="workbench-card-title">
          {title}
          <Tag color={overdue ? 'error' : 'processing'}>{items.length}</Tag>
        </span>
      }
    >
      {items.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <ul className="workbench-reminder-list" aria-label={title}>
          {items.map((item) => (
            <li key={item.customerId} className="workbench-reminder-item">
              <div className="workbench-reminder-main">
                <div className="workbench-reminder-body">
                  <div className="workbench-reminder-heading">
                    <Link to={`/customers/${item.customerId}`} className="workbench-entity-link">
                      {item.customerName}
                    </Link>
                    <Tag color={CUSTOMER_STAGE_TAG_COLORS[item.stage]}>
                      {CUSTOMER_STAGE_LABELS[item.stage]}
                    </Tag>
                    <Tag>意向{CUSTOMER_INTENTION_LABELS[item.intention]}</Tag>
                  </div>
                  <div className="workbench-reminder-meta">
                    <span>下次跟进：{formatDateOnly(item.nextFollowUpDate)}</span>
                    <span>上次跟进：{formatDateTime(item.lastFollowUpAt)}</span>
                    {overdue && <Tag color="error">逾期 {item.overdueDays} 天</Tag>}
                  </div>
                </div>
                <Button
                  size="small"
                  type="primary"
                  onClick={() => onWrite(item.customerId, item.customerName)}
                >
                  写跟进
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface PaymentReminderCardProps {
  title: string;
  items: PaymentPlanReminderData[];
  emptyTitle: string;
  emptyDescription: string;
  overdue?: boolean;
  onPay(dealId: number): void;
}

function PaymentReminderCard({
  title,
  items,
  emptyTitle,
  emptyDescription,
  overdue = false,
  onPay,
}: PaymentReminderCardProps) {
  return (
    <Card
      className="ui-card workbench-card"
      title={
        <span className="workbench-card-title">
          {title}
          <Tag color={overdue ? 'error' : 'warning'}>{items.length}</Tag>
        </span>
      }
    >
      {items.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <ul className="workbench-reminder-list" aria-label={title}>
          {items.map((item) => (
            <li key={item.planId} className="workbench-reminder-item">
              <div className="workbench-reminder-main">
                <div className="workbench-reminder-body">
                  <div className="workbench-reminder-heading">
                    <Link to={`/customers/${item.customerId}`} className="workbench-entity-link">
                      {item.customerName}
                    </Link>
                    <span className="workbench-separator">·</span>
                    <Link to={`/deals/${item.dealId}`} className="workbench-entity-link">
                      {item.dealName}
                    </Link>
                  </div>
                  <div className="workbench-reminder-meta">
                    <span>{item.planName}</span>
                    <span>到期日：{item.dueDate}</span>
                    {overdue ? (
                      <Tag color="error">逾期 {item.overdueDays} 天</Tag>
                    ) : item.daysUntilDue === 0 ? (
                      <Tag color="warning">今天到期</Tag>
                    ) : (
                      <Tag color="processing">{item.daysUntilDue} 天后到期</Tag>
                    )}
                  </div>
                </div>
                <div className="workbench-reminder-side">
                  <span className="workbench-reminder-amount">
                    {formatAmount(item.outstandingCents)} 元
                  </span>
                  <Button size="small" type="primary" onClick={() => onPay(item.dealId)}>
                    登记回款
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface PendingReimbursementCardProps {
  totalCents: number;
  items: PendingReimbursementItem[];
  onEdit(expense: PendingReimbursementItem): void;
}

function PendingReimbursementCard({
  totalCents,
  items,
  onEdit,
}: PendingReimbursementCardProps) {
  return (
    <Card
      className="ui-card workbench-card workbench-card--wide"
      title={
        <span className="workbench-card-title">
          待报销提醒
          <Tag color="warning">{items.length}</Tag>
        </span>
      }
      extra={
        <span className="workbench-pending-total">
          个人垫付待报销合计 <strong>{formatAmount(totalCents)} 元</strong>
        </span>
      }
    >
      {items.length === 0 ? (
        <EmptyState
          title="暂无待报销费用"
          description="支付方为“个人垫付”且报销状态为“待报销”的费用会显示在这里。"
        />
      ) : (
        <ul className="workbench-pending-list" aria-label="待报销费用明细">
          {items.map((item) => (
            <li key={item.id} className="workbench-pending-item">
              <div className="workbench-pending-main">
                <span className="workbench-pending-desc">{item.description}</span>
                <Tag>{EXPENSE_CATEGORY_LABELS[item.category]}</Tag>
              </div>
              <div className="workbench-pending-meta">
                <span>{item.expenseDate}</span>
                <span>{item.customerName ?? '未归属客户'}</span>
                <span>{REIMBURSEMENT_STATUS_LABELS[item.reimbursementStatus]}</span>
              </div>
              <div className="workbench-pending-side">
                <strong>{formatAmount(item.amountCents)} 元</strong>
                <Button size="small" onClick={() => onEdit(item)}>
                  编辑 / 标记报销
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function WorkbenchPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialMonth = useMemo(() => {
    const raw = searchParams.get('month');
    return raw !== null && MONTH_PATTERN.test(raw) ? raw : getCurrentMonth();
  }, [searchParams]);
  const [month, setMonth] = useState(initialMonth);
  const todayLabel = useMemo(() => getCurrentDateLabel(), []);
  const [data, setData] = useState<WorkbenchData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [followUpModal, setFollowUpModal] = useState<FollowUpModalState>(CLOSED_FOLLOW_UP_MODAL);
  const [paymentModal, setPaymentModal] = useState<PaymentModalState>(CLOSED_PAYMENT_MODAL);
  const [expenseModal, setExpenseModal] = useState<ExpenseModalState>(CLOSED_EXPENSE_MODAL);

  const reload = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    workbenchApi
      .get({ month })
      .then((result) => {
        if (!cancelled) {
          setData(result);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof ApiClientError ? error.message : '加载工作台数据失败，请稍后重试',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [month, reloadKey]);

  const handleMonthChange = (value: string) => {
    if (!MONTH_PATTERN.test(value) || value === month) {
      return;
    }
    setData(null);
    setMonth(value);
  };

  const openFollowUpModal = (customerId?: number, customerName?: string) => {
    setFollowUpModal({ open: true, customerId, customerName });
  };

  const closeFollowUpModal = () => {
    setFollowUpModal(CLOSED_FOLLOW_UP_MODAL);
  };

  const handleFollowUpSaved = () => {
    setFollowUpModal(CLOSED_FOLLOW_UP_MODAL);
    reload();
  };

  const openPaymentModal = (initialDealId?: number) => {
    setPaymentModal({ open: true, initialDealId });
  };

  const closePaymentModal = () => {
    setPaymentModal(CLOSED_PAYMENT_MODAL);
  };

  const handlePaymentSaved = () => {
    setPaymentModal(CLOSED_PAYMENT_MODAL);
    reload();
  };

  const openCreateExpense = () => {
    setExpenseModal({ open: true, expense: null });
  };

  const openEditExpense = (expense: PendingReimbursementItem) => {
    setExpenseModal({ open: true, expense });
  };

  const closeExpenseModal = () => {
    setExpenseModal(CLOSED_EXPENSE_MODAL);
  };

  const handleExpenseSaved = () => {
    setExpenseModal(CLOSED_EXPENSE_MODAL);
    reload();
  };

  const header = (
    <div className="ui-page-header">
      <div className="ui-page-heading">
        <h1 className="ui-page-title">工作台</h1>
        <p className="ui-page-desc">
          今天要跟进谁、该催哪笔款、本月做了多少，一屏看清。
        </p>
      </div>
      <div className="ui-actions workbench-quick-actions" role="group" aria-label="快捷操作">
        <Button type="primary" onClick={() => setCustomerModalOpen(true)}>
          新建客户
        </Button>
        <Button onClick={() => openFollowUpModal()}>写跟进</Button>
        <Button onClick={() => openPaymentModal()}>记回款</Button>
        <Button onClick={openCreateExpense}>记费用</Button>
        <Button onClick={() => navigate('/materials?upload=1')}>上传资料</Button>
      </div>
    </div>
  );

  if (loading && data === null) {
    return (
      <PageContainer>
        {header}
        <LoadingState tip="正在加载工作台数据" />
      </PageContainer>
    );
  }

  if (errorMessage !== null && data === null) {
    return (
      <PageContainer>
        {header}
        <ErrorState
          title="无法加载工作台"
          message={errorMessage}
          onRetry={reload}
        />
      </PageContainer>
    );
  }

  if (data === null) {
    return (
      <PageContainer>
        {header}
        <LoadingState tip="正在加载工作台数据" />
      </PageContainer>
    );
  }

  const { reminders, overview } = data;
  const metrics = [
    {
      key: 'newCustomers',
      label: '新增客户',
      value: `${overview.newCustomersCount} 位`,
      hint: '本月创建且未归档',
    },
    {
      key: 'followUps',
      label: '跟进次数',
      value: `${overview.followUpCount} 次`,
      hint: '本月跟进记录（不含归档客户）',
    },
    {
      key: 'dealAmount',
      label: '成交金额（元）',
      value: formatAmount(overview.dealAmountCents),
      hint: '成交日期在当月且状态为生效',
    },
    {
      key: 'paymentAmount',
      label: '回款金额（元）',
      value: formatAmount(overview.paymentAmountCents),
      hint: '回款日期在当月且状态为生效',
    },
    {
      key: 'receivable',
      label: '当前应收余额（元）',
      value: formatAmount(overview.receivableBalanceCents),
      hint: '实时快照：全部生效成交单未收金额合计',
    },
    {
      key: 'overdue',
      label: '当前逾期金额（元）',
      value: formatAmount(overview.overdueAmountCents),
      hint: '实时快照：到期日早于今天且未结清的未收金额合计',
    },
    {
      key: 'expense',
      label: '销售费用（元）',
      value: formatAmount(overview.expenseAmountCents),
      hint: '费用日期在当月且状态为生效',
    },
    {
      key: 'net',
      label: '净贡献（参考，非利润）',
      value: formatAmount(overview.netContributionCents),
      hint: '本月回款金额 − 本月费用总额',
      negative: overview.netContributionCents < 0,
    },
  ];

  return (
    <PageContainer>
      {header}

      {errorMessage !== null && (
        <Alert
          type="error"
          showIcon
          role="alert"
          className="workbench-alert"
          title={errorMessage}
          action={
            <Button size="small" onClick={reload}>
              重试
            </Button>
          }
        />
      )}

      <section aria-labelledby="workbench-reminders-title" className="workbench-section">
        <div className="workbench-section-header">
          <h2 id="workbench-reminders-title" className="workbench-section-title">
            待办与提醒
          </h2>
          <span className="workbench-section-extra">
            当前日期：{todayLabel}
          </span>
        </div>
        <div className="workbench-reminder-grid">
          <FollowUpReminderCard
            title="今日待跟进"
            items={reminders.todayFollowUps}
            emptyTitle="今日暂无待跟进客户"
            emptyDescription="给客户写完跟进并设置下次跟进日期后，到期当天会出现在这里。"
            onWrite={(customerId, customerName) => openFollowUpModal(customerId, customerName)}
          />
          <FollowUpReminderCard
            title="已逾期跟进"
            items={reminders.overdueFollowUps}
            emptyTitle="暂无逾期跟进"
            emptyDescription="所有计划内的客户跟进都按时处理了。"
            overdue
            onWrite={(customerId, customerName) => openFollowUpModal(customerId, customerName)}
          />
          <PaymentReminderCard
            title="近 7 天待回款"
            items={reminders.upcomingPayments}
            emptyTitle="近 7 天暂无待回款"
            emptyDescription="到期日在今天至未来 7 天内的未结清回款计划会显示在这里。"
            onPay={(dealId) => openPaymentModal(dealId)}
          />
          <PaymentReminderCard
            title="已逾期回款"
            items={reminders.overduePayments}
            emptyTitle="暂无逾期回款"
            emptyDescription="所有到期回款计划均已按时结清。"
            overdue
            onPay={(dealId) => openPaymentModal(dealId)}
          />
          <PendingReimbursementCard
            totalCents={reminders.pendingReimbursements.totalCents}
            items={reminders.pendingReimbursements.items}
            onEdit={openEditExpense}
          />
        </div>
      </section>

      <section aria-labelledby="workbench-overview-title" className="workbench-section">
        <Card className="ui-card workbench-overview-card">
          <div className="workbench-overview-header">
            <div className="workbench-overview-heading">
              <h2 id="workbench-overview-title" className="workbench-section-title">
                本月概览
              </h2>
              <span className="workbench-section-extra">统计月份：{data.month}</span>
            </div>
            <div className="workbench-overview-controls">
              <Input
                type="month"
                aria-label="统计月份"
                value={month}
                onChange={(event) => handleMonthChange(event.target.value)}
                className="workbench-month-input"
              />
              <Link to={`/stats?month=${month}`} className="workbench-stats-link">
                查看完整统计 →
              </Link>
            </div>
          </div>
          <div className="workbench-metric-grid">
            {metrics.map((item) => (
              <div key={item.key} className="workbench-metric-item">
                <div className="workbench-metric-label">{item.label}</div>
                <div
                  className={
                    item.negative === true
                      ? 'workbench-metric-value workbench-metric-value--negative'
                      : 'workbench-metric-value'
                  }
                >
                  {item.value}
                </div>
                <div className="workbench-metric-hint">{item.hint}</div>
              </div>
            ))}
          </div>
          <p className="workbench-footnote">
            口径说明：成交金额按成交日期、回款金额按回款日期、费用按费用日期归属月份；新增客户与跟进次数不含归档客户。净贡献（参考）=
            当月回款金额 − 当月费用总额，仅作个人复盘参考，非利润（未扣除产品成本、税费及佣金）。当前应收余额与当前逾期金额为实时快照，不随统计月份变化。
          </p>
        </Card>
      </section>

      <CustomerFormModal
        open={customerModalOpen}
        customer={null}
        onClose={() => setCustomerModalOpen(false)}
        onSaved={() => {
          setCustomerModalOpen(false);
          reload();
        }}
      />

      <FollowUpFormModal
        open={followUpModal.open}
        customerId={followUpModal.customerId}
        customerName={followUpModal.customerName}
        followUp={null}
        onClose={closeFollowUpModal}
        onSaved={handleFollowUpSaved}
      />

      <PaymentFormModal
        open={paymentModal.open}
        mode="create"
        payment={null}
        initialDealId={paymentModal.initialDealId}
        onClose={closePaymentModal}
        onSaved={handlePaymentSaved}
      />

      <ExpenseFormModal
        open={expenseModal.open}
        expense={expenseModal.expense}
        onClose={closeExpenseModal}
        onSaved={handleExpenseSaved}
      />
    </PageContainer>
  );
}
