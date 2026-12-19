import { Button, Card, Space } from 'antd';
import { Link } from 'react-router-dom';
import type { CustomerMetrics, DealDetailData, PaymentListItem } from '../../shared/api';
import { EmptyState, ErrorState, LoadingState } from '../components';
import {
  DealStatusTag,
  PaymentPlanTable,
  PaymentRecordsTable,
  PaymentStatusTag,
} from '../components/PaymentTables';
import { formatAmount, formatDateOnly } from '../format';

export interface CustomerDealsTabProps {
  deals: DealDetailData[] | null;
  loading: boolean;
  errorMessage: string | null;
  archived: boolean;
  metrics: CustomerMetrics;
  onRetry(): void;
  onCreatePayment(dealId: number): void;
  onViewPayment(payment: PaymentListItem): void;
  onEditPayment(payment: PaymentListItem): void;
  onVoidPayment(payment: PaymentListItem): void;
  onRestorePayment(payment: PaymentListItem): void;
}

export function CustomerDealsTab({
  deals,
  loading,
  errorMessage,
  archived,
  metrics,
  onRetry,
  onCreatePayment,
  onViewPayment,
  onEditPayment,
  onVoidPayment,
  onRestorePayment,
}: CustomerDealsTabProps) {
  if (loading && deals === null) {
    return <LoadingState tip="正在加载成交与回款" />;
  }
  if (errorMessage !== null) {
    return <ErrorState title="无法加载成交与回款" message={errorMessage} onRetry={onRetry} />;
  }
  if (deals === null || deals.length === 0) {
    return (
      <Card className="ui-card">
        <EmptyState
          title="暂无成交单"
          description="该客户暂无成交单与回款记录；成交单创建后将在此展示回款计划、回款记录与实时指标。"
        />
      </Card>
    );
  }

  return (
    <div className="customer-stack">
      <Card
        className="ui-card"
        title="回款指标"
        extra={
          metrics.paymentStatus === null ? undefined : (
            <PaymentStatusTag status={metrics.paymentStatus} />
          )
        }
      >
        <div className="customer-metric-grid">
          <div className="customer-metric-item">
            <div className="customer-metric-label">累计成交</div>
            <div className="customer-metric-value">
              {formatAmount(metrics.totalDealAmountCents)} 元
            </div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">累计回款</div>
            <div className="customer-metric-value">{formatAmount(metrics.totalPaidCents)} 元</div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">待收</div>
            <div className="customer-metric-value">{formatAmount(metrics.receivableCents)} 元</div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">逾期</div>
            <div className="customer-metric-value">{formatAmount(metrics.overdueCents)} 元</div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">累计费用</div>
            <div className="customer-metric-value">
              {formatAmount(metrics.associatedExpenseCents)} 元
            </div>
          </div>
        </div>
        <p className="customer-placeholder-text">
          口径说明：按客户名下全部生效成交单与生效关联费用实时计算；净贡献 = 累计回款 −
          关联费用，仅作复盘参考。
        </p>
      </Card>

      {deals.map((item) => {
        const canRegister =
          !archived && item.deal.status === 'active' && item.ledger.outstandingCents > 0;
        return (
          <Card
            key={item.deal.id}
            className="ui-card"
            title={
              <Space size="small" wrap>
                <span>{item.deal.name}</span>
                <DealStatusTag status={item.deal.status} />
                <PaymentStatusTag status={item.ledger.status} />
              </Space>
            }
            extra={
              <Space size="small" wrap>
                <Button
                  type="primary"
                  size="small"
                  disabled={!canRegister}
                  onClick={() => onCreatePayment(item.deal.id)}
                >
                  登记回款
                </Button>
                <Link to={`/deals/${item.deal.id}`}>
                  <Button size="small">查看成交单详情</Button>
                </Link>
              </Space>
            }
          >
            <p className="customer-placeholder-text payment-deal-meta">
              成交日期：{formatDateOnly(item.deal.dealDate)} · 成交金额：
              {formatAmount(item.deal.amountCents)} 元 · 累计已回款：
              {formatAmount(item.ledger.totalPaidCents)} 元 · 待收金额：
              {formatAmount(item.ledger.outstandingCents)} 元 · 逾期金额：
              {formatAmount(item.ledger.overdueCents)} 元
            </p>
            <h3 className="payment-section-title">回款计划</h3>
            <PaymentPlanTable plans={item.ledger.plans} />
            <h3 className="payment-section-title">回款记录</h3>
            <PaymentRecordsTable
              payments={item.payments}
              onView={onViewPayment}
              onEdit={onEditPayment}
              onVoid={onVoidPayment}
              onRestore={onRestorePayment}
            />
          </Card>
        );
      })}
    </div>
  );
}
