import {
  App as AntdApp,
  Alert,
  Button,
  Card,
  Descriptions,
  Input,
  Modal,
  Progress,
  Select,
  Space,
  type DescriptionsProps,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { DealDetailData, PaymentListItem } from '../../shared/api';
import { formatCents } from '../../shared/money';
import { ApiClientError, dealApi, paymentApi } from '../api';
import { ErrorState, LoadingState, PageContainer } from '../components';
import { PaymentFormModal, type PaymentModalMode } from '../components/PaymentFormModal';
import {
  DealStatusTag,
  PaymentPlanTable,
  PaymentRecordsTable,
  PaymentStatusTag,
} from '../components/PaymentTables';
import { formatAmount, formatDateOnly, formatDateTime } from '../format';

function parseDealId(raw: string | undefined): number | null {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    return null;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

type VoidFallbackStage = 'following' | 'paused' | 'lost';

interface PaymentModalState {
  open: boolean;
  mode: PaymentModalMode;
  payment: PaymentListItem | null;
}

const CLOSED_PAYMENT_MODAL: PaymentModalState = {
  open: false,
  mode: 'create',
  payment: null,
};

export function DealDetailPage() {
  const { message, modal } = AntdApp.useApp();
  const { dealId: rawDealId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const dealId = parseDealId(rawDealId);

  const [detail, setDetail] = useState<DealDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [paymentModal, setPaymentModal] = useState<PaymentModalState>(CLOSED_PAYMENT_MODAL);
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidSubmitting, setVoidSubmitting] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);
  const [fallbackStage, setFallbackStage] = useState<VoidFallbackStage>('following');
  const [voidLostReason, setVoidLostReason] = useState('');

  const reload = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  const handleBack = useCallback(() => {
    if (location.key !== 'default') {
      navigate(-1);
    } else {
      navigate('/deals');
    }
  }, [location.key, navigate]);

  useEffect(() => {
    if (dealId === null) {
      setDetail(null);
      setLoading(false);
      setErrorMessage('成交单不存在或已被移除');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    dealApi
      .get(dealId)
      .then((data) => {
        if (!cancelled) {
          setDetail(data);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDetail(null);
          setErrorMessage(
            error instanceof ApiClientError ? error.message : '加载成交单详情失败，请稍后重试',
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
  }, [dealId, reloadKey]);

  const closePaymentModal = useCallback(() => {
    setPaymentModal(CLOSED_PAYMENT_MODAL);
  }, []);

  const handlePaymentSaved = useCallback(() => {
    setPaymentModal(CLOSED_PAYMENT_MODAL);
    setReloadKey((value) => value + 1);
  }, []);

  const openCreatePayment = () => {
    setPaymentModal({ open: true, mode: 'create', payment: null });
  };

  const handleVoidPayment = (payment: PaymentListItem) => {
    modal.confirm({
      title: '确认作废该笔回款？',
      content: `作废后该笔回款不再计入回款金额与冲抵结果（回款金额 ${formatCents(
        payment.amountCents,
      )} 元），记录将保留在“已作废”中，可后续恢复。`,
      okText: '确认作废',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await paymentApi.void(payment.id);
          message.success('回款记录已作废');
          reload();
        } catch (error) {
          message.error(
            error instanceof ApiClientError ? error.message : '作废回款失败，请稍后重试',
          );
        }
      },
    });
  };

  const handleRestorePayment = (payment: PaymentListItem) => {
    modal.confirm({
      title: '确认恢复该笔回款？',
      content: '恢复后该笔回款将重新参与冲抵与统计；若金额超过当前未收总额将无法恢复。',
      okText: '确认恢复',
      cancelText: '取消',
      onOk: async () => {
        try {
          await paymentApi.restore(payment.id);
          message.success('回款记录已恢复');
          reload();
        } catch (error) {
          message.error(
            error instanceof ApiClientError ? error.message : '恢复回款失败，请稍后重试',
          );
        }
      },
    });
  };

  const handleOpenVoid = () => {
    setVoidError(null);
    setFallbackStage('following');
    setVoidLostReason('');
    setVoidOpen(true);
  };

  const handleSubmitVoid = async () => {
    if (dealId === null) {
      return;
    }
    setVoidError(null);
    const needFallback =
      detail !== null && detail.customerStage === 'won' && detail.customerActiveDealCount === 1;
    if (needFallback && fallbackStage === 'lost' && voidLostReason.trim() === '') {
      setVoidError('阶段为流失时必须填写流失原因');
      return;
    }
    setVoidSubmitting(true);
    try {
      await dealApi.void(
        dealId,
        needFallback
          ? {
              fallbackStage,
              fallbackLostReason: fallbackStage === 'lost' ? voidLostReason.trim() : undefined,
            }
          : {},
      );
      message.success('成交单已作废');
      setVoidOpen(false);
      reload();
    } catch (error) {
      setVoidError(error instanceof ApiClientError ? error.message : '作废成交单失败，请稍后重试');
    } finally {
      setVoidSubmitting(false);
    }
  };

  const backButton = (
    <Button type="link" size="small" className="customer-back-button" onClick={handleBack}>
      ← 返回成交与回款
    </Button>
  );

  if (loading && detail === null) {
    return (
      <PageContainer>
        <div>{backButton}</div>
        <LoadingState tip="正在加载成交单详情" />
      </PageContainer>
    );
  }

  if (detail === null) {
    return (
      <PageContainer>
        <div>{backButton}</div>
        <ErrorState
          title="无法加载成交单"
          message={errorMessage ?? '成交单不存在或已被移除'}
          onRetry={dealId === null ? undefined : reload}
        />
      </PageContainer>
    );
  }

  const { deal, ledger } = detail;
  const needsFallback = detail.customerStage === 'won' && detail.customerActiveDealCount === 1;
  const canRegister = deal.status === 'active' && ledger.outstandingCents > 0;
  const canVoid = deal.status === 'active' && detail.activePaymentCount === 0;
  const paidPercent =
    ledger.dealAmountCents > 0
      ? Math.min(100, Math.round((ledger.totalPaidCents / ledger.dealAmountCents) * 100))
      : 0;

  const infoItems: DescriptionsProps['items'] = [
    {
      key: 'customer',
      label: '所属客户',
      children: <Link to={`/customers/${deal.customerId}?tab=deals`}>{detail.customerName}</Link>,
    },
    { key: 'dealDate', label: '成交日期', children: formatDateOnly(deal.dealDate) },
    { key: 'amount', label: '成交金额', children: `${formatAmount(deal.amountCents)} 元` },
    {
      key: 'expectedSettleDate',
      label: '预计结清日',
      children: formatDateOnly(detail.expectedSettleDate),
    },
    { key: 'status', label: '成交单状态', children: <DealStatusTag status={deal.status} /> },
    {
      key: 'paymentStatus',
      label: '回款状态',
      children: <PaymentStatusTag status={ledger.status} />,
    },
    {
      key: 'remark',
      label: '备注',
      span: 2,
      children: deal.remark === '' ? '—' : deal.remark,
    },
    { key: 'createdAt', label: '创建时间', children: formatDateTime(deal.createdAt) },
    { key: 'updatedAt', label: '更新时间', children: formatDateTime(deal.updatedAt) },
  ];

  return (
    <PageContainer>
      <div className="ui-page-header">
        <div className="ui-page-heading">
          <div>{backButton}</div>
          <h1 className="ui-page-title">{deal.name}</h1>
          <p className="ui-page-desc">
            成交单编号 #{deal.id} · 客户：{detail.customerName}
          </p>
          <Space size="small" wrap className="payment-title-tags">
            <DealStatusTag status={deal.status} />
            <PaymentStatusTag status={ledger.status} />
          </Space>
        </div>
        <div className="ui-actions">
          <Button type="primary" disabled={!canRegister} onClick={openCreatePayment}>
            登记回款
          </Button>
          <Button danger disabled={!canVoid} onClick={handleOpenVoid}>
            作废成交单
          </Button>
        </div>
      </div>

      {deal.status === 'voided' && (
        <Alert
          type="warning"
          showIcon
          role="status"
          title="该成交单已作废"
          description="作废成交单不参与成交、回款与逾期统计，回款计划与回款记录仅保留查看。"
        />
      )}
      {deal.status === 'active' && detail.activePaymentCount > 0 && (
        <Alert
          type="warning"
          showIcon
          role="status"
          title="存在生效回款记录，暂不能作废成交单"
          description="请先作废或调整相关生效回款记录后再作废成交单。"
        />
      )}

      <Card className="ui-card" title="回款进度">
        <Progress
          percent={paidPercent}
          status={ledger.status === 'overdue' ? 'exception' : 'normal'}
        />
        <div className="customer-metric-grid deal-metric-grid">
          <div className="customer-metric-item">
            <div className="customer-metric-label">成交金额</div>
            <div className="customer-metric-value">{formatAmount(ledger.dealAmountCents)} 元</div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">累计已回款</div>
            <div className="customer-metric-value">{formatAmount(ledger.totalPaidCents)} 元</div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">待收金额</div>
            <div className="customer-metric-value">{formatAmount(ledger.outstandingCents)} 元</div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">其中逾期金额</div>
            <div className="customer-metric-value">{formatAmount(ledger.overdueCents)} 元</div>
          </div>
        </div>
      </Card>

      <Card className="ui-card" title="基础信息">
        <Descriptions column={2} items={infoItems} />
      </Card>

      <Card className="ui-card" title="回款计划">
        <PaymentPlanTable plans={ledger.plans} />
      </Card>

      <Card
        className="ui-card"
        title="回款记录"
        extra={
          <Button type="primary" size="small" disabled={!canRegister} onClick={openCreatePayment}>
            登记回款
          </Button>
        }
      >
        <PaymentRecordsTable
          payments={detail.payments}
          onView={(payment) => setPaymentModal({ open: true, mode: 'view', payment })}
          onEdit={(payment) => setPaymentModal({ open: true, mode: 'edit', payment })}
          onVoid={handleVoidPayment}
          onRestore={handleRestorePayment}
        />
      </Card>

      <Card className="ui-card" title="关联费用">
        <div className="customer-metric-grid deal-metric-grid">
          <div className="customer-metric-item">
            <div className="customer-metric-label">关联费用合计</div>
            <div className="customer-metric-value">
              {formatAmount(detail.associatedExpenseCents)} 元
            </div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">净贡献（参考）</div>
            <div className="customer-metric-value">
              {formatAmount(detail.netContributionCents)} 元
            </div>
          </div>
        </div>
        <p className="customer-placeholder-text">
          口径说明：关联费用仅统计关联到该成交单的生效费用；净贡献 = 累计回款 −
          关联费用，仅作复盘参考，非利润。费用明细由费用模块维护。
        </p>
      </Card>

      <PaymentFormModal
        open={paymentModal.open}
        mode={paymentModal.mode}
        payment={paymentModal.payment}
        initialDealId={deal.id}
        onClose={closePaymentModal}
        onSaved={handlePaymentSaved}
      />

      <Modal
        title="确认作废成交单？"
        open={voidOpen}
        onCancel={() => {
          if (!voidSubmitting) {
            setVoidOpen(false);
          }
        }}
        footer={null}
        width={560}
      >
        {voidError !== null && (
          <Alert type="error" showIcon role="alert" title={voidError} className="modal-alert" />
        )}
        <p className="customer-placeholder-text">
          作废后该成交单不再计入成交、回款与逾期统计；已关联费用将解除与成交单的关联并保留客户关联。此操作不可恢复。
        </p>
        {needsFallback && (
          <div className="payment-void-fields">
            <div className="payment-void-label">客户回退阶段</div>
            <Select<VoidFallbackStage>
              aria-label="客户回退阶段"
              value={fallbackStage}
              onChange={setFallbackStage}
              options={[
                { value: 'following', label: '跟进中' },
                { value: 'paused', label: '暂停' },
                { value: 'lost', label: '流失' },
              ]}
            />
            {fallbackStage === 'lost' && (
              <Input.TextArea
                aria-label="流失原因"
                rows={2}
                maxLength={500}
                placeholder="请输入流失原因（必填）"
                value={voidLostReason}
                onChange={(event) => setVoidLostReason(event.target.value)}
              />
            )}
          </div>
        )}
        <div className="modal-actions payment-void-actions">
          <Button onClick={() => setVoidOpen(false)} disabled={voidSubmitting}>
            取消
          </Button>
          <Button danger loading={voidSubmitting} onClick={() => void handleSubmitVoid()}>
            确认作废
          </Button>
        </div>
      </Modal>
    </PageContainer>
  );
}
