import {
  App as AntdApp,
  Alert,
  Button,
  Descriptions,
  Form,
  Input,
  Modal,
  Select,
  Tag,
  type DescriptionsProps,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import type {
  DealListItem,
  PaymentCreateFormInput,
  PaymentListItem,
  PaymentUpdateFormInput,
} from '../../shared/api';
import type { PaymentMethod } from '../../shared/domain';
import {
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_OPTIONS,
  PAYMENT_RECORD_STATUS_LABELS,
  PAYMENT_RECORD_STATUS_TAG_COLORS,
} from '../../shared/labels';
import { formatCents, formatCentsInput, parseYuanToCents } from '../../shared/money';
import { ApiClientError, dealApi, paymentApi } from '../api';
import { formatAllocationSummaryText, formatDateTime, getTodayDateOnly } from '../format';

export type PaymentModalMode = 'create' | 'edit' | 'view';

export interface PaymentFormModalProps {
  open: boolean;
  mode: PaymentModalMode;
  payment?: PaymentListItem | null;
  initialDealId?: number;
  initialCustomerId?: number;
  onClose(): void;
  onSaved?(payment: PaymentListItem): void;
}

interface PaymentFormValues {
  dealId?: number;
  paymentDate: string;
  amountYuan: string;
  method: PaymentMethod;
  referenceNo?: string;
  remark?: string;
}

type PaymentFieldName =
  'dealId' | 'paymentDate' | 'amountYuan' | 'method' | 'referenceNo' | 'remark';

function getErrorField(details: unknown): string | undefined {
  if (typeof details === 'object' && details !== null && 'field' in details) {
    const field = (details as { field?: unknown }).field;
    return typeof field === 'string' ? field : undefined;
  }
  return undefined;
}

function mapServerField(field: string | undefined): PaymentFieldName | undefined {
  switch (field) {
    case 'amountCents':
      return 'amountYuan';
    case 'dealId':
      return 'dealId';
    case 'paymentDate':
      return 'paymentDate';
    case 'method':
      return 'method';
    case 'referenceNo':
      return 'referenceNo';
    case 'remark':
      return 'remark';
    default:
      return undefined;
  }
}

export function PaymentFormModal({
  open,
  mode,
  payment = null,
  initialDealId,
  initialCustomerId,
  onClose,
  onSaved,
}: PaymentFormModalProps) {
  const { message } = AntdApp.useApp();
  const [form] = Form.useForm<PaymentFormValues>();
  const today = getTodayDateOnly();
  const [deals, setDeals] = useState<DealListItem[]>([]);
  const [dealsLoading, setDealsLoading] = useState(false);
  const [dealsError, setDealsError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const selectedDealId = Form.useWatch('dealId', form);

  useEffect(() => {
    if (!open) {
      return;
    }
    setErrorMessage(null);
    setDealsError(null);
    if (mode === 'view') {
      return;
    }
    if (mode === 'edit') {
      setDeals([]);
      setDealsLoading(false);
      if (payment !== null) {
        form.resetFields();
        form.setFieldsValue({
          dealId: payment.dealId,
          paymentDate: payment.paymentDate,
          amountYuan: formatCentsInput(payment.amountCents),
          method: payment.method,
          referenceNo: payment.referenceNo,
          remark: payment.remark,
        });
      }
      return;
    }
    form.resetFields();
    setDeals([]);
    form.setFieldsValue({
      dealId: undefined,
      paymentDate: today,
      amountYuan: '',
      method: 'bank_transfer',
      referenceNo: '',
      remark: '',
    });
    let cancelled = false;
    setDealsLoading(true);
    dealApi
      .list({
        status: 'active',
        customerId: initialCustomerId,
        sortBy: 'dealDate',
        sortOrder: 'desc',
        pageSize: 100,
      })
      .then((result) => {
        if (cancelled) {
          return;
        }
        setDeals(result.items);
        let defaultDealId: number | undefined;
        if (initialDealId !== undefined) {
          defaultDealId = result.items.some((item) => item.deal.id === initialDealId)
            ? initialDealId
            : undefined;
        } else if (initialCustomerId !== undefined) {
          const preferred =
            result.items.find((item) => item.outstandingCents > 0) ?? result.items[0];
          defaultDealId = preferred?.deal.id;
        }
        if (defaultDealId !== undefined) {
          form.setFieldsValue({ dealId: defaultDealId });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDealsError(
            error instanceof ApiClientError ? error.message : '加载生效成交单失败，请稍后重试',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setDealsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, mode, payment, initialDealId, initialCustomerId, form, today]);

  const selectedDeal = useMemo(
    () => deals.find((item) => item.deal.id === selectedDealId),
    [deals, selectedDealId],
  );
  const isEdit = mode === 'edit';
  const customerName = isEdit
    ? (payment?.customerName ?? '—')
    : (selectedDeal?.customerName ?? '—');
  const maxAmountCents = isEdit
    ? (payment?.editableMaxAmountCents ?? 0)
    : (selectedDeal?.outstandingCents ?? 0);
  const dealLocked = isEdit || (mode === 'create' && initialDealId !== undefined);

  const handleClose = () => {
    if (submitting) {
      return;
    }
    form.resetFields();
    setErrorMessage(null);
    onClose();
  };

  const handleFinish = async (values: PaymentFormValues) => {
    if (mode === 'view') {
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const amountCents = parseYuanToCents(values.amountYuan);
      const referenceNo = (values.referenceNo ?? '').trim();
      const remark = (values.remark ?? '').trim();
      let saved: PaymentListItem;
      if (isEdit) {
        if (payment === null) {
          throw new Error('缺少回款记录');
        }
        const payload: PaymentUpdateFormInput = {
          paymentDate: values.paymentDate,
          amountCents,
          method: values.method,
          referenceNo,
          remark,
        };
        saved = await paymentApi.update(payment.id, payload);
        message.success('回款信息已更新');
      } else {
        if (values.dealId === undefined) {
          throw new Error('缺少成交单');
        }
        const payload: PaymentCreateFormInput = {
          dealId: values.dealId,
          paymentDate: values.paymentDate,
          amountCents,
          method: values.method,
          referenceNo,
          remark,
        };
        saved = await paymentApi.create(payload);
        message.success('回款登记成功');
      }
      form.resetFields();
      onSaved?.(saved);
    } catch (error) {
      if (error instanceof ApiClientError) {
        const field = mapServerField(getErrorField(error.details));
        if (field !== undefined) {
          form.setFields([{ name: field, errors: [error.message] }]);
        } else {
          setErrorMessage(error.message);
        }
      } else {
        setErrorMessage(isEdit ? '保存回款失败，请稍后重试' : '登记回款失败，请稍后重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === 'view') {
    if (payment === null) {
      return null;
    }
    const items: DescriptionsProps['items'] = [
      { key: 'customer', label: '所属客户', children: payment.customerName },
      { key: 'deal', label: '所属成交单', children: payment.dealName },
      { key: 'paymentDate', label: '回款日期', children: payment.paymentDate },
      { key: 'amount', label: '回款金额', children: `${formatCents(payment.amountCents)} 元` },
      { key: 'method', label: '回款方式', children: PAYMENT_METHOD_LABELS[payment.method] },
      {
        key: 'status',
        label: '状态',
        children: (
          <Tag color={PAYMENT_RECORD_STATUS_TAG_COLORS[payment.status]}>
            {PAYMENT_RECORD_STATUS_LABELS[payment.status]}
          </Tag>
        ),
      },
      {
        key: 'referenceNo',
        label: '流水号/凭证号',
        children: payment.referenceNo === '' ? '—' : payment.referenceNo,
      },
      { key: 'createdAt', label: '登记时间', children: formatDateTime(payment.createdAt) },
      { key: 'updatedAt', label: '更新时间', children: formatDateTime(payment.updatedAt) },
      ...(payment.voidedAt === null
        ? []
        : [{ key: 'voidedAt', label: '作废时间', children: formatDateTime(payment.voidedAt) }]),
      { key: 'attachments', label: '凭证附件', children: '暂未支持上传（P1 功能）' },
      {
        key: 'remark',
        label: '备注',
        span: 2,
        children: payment.remark === '' ? '—' : payment.remark,
      },
      {
        key: 'allocations',
        label: '冲抵明细',
        span: 2,
        children: (
          <div>
            <div>{formatAllocationSummaryText(payment.allocations, payment.status)}</div>
            {payment.status === 'active' && payment.unallocatedCents > 0 && (
              <div>未分配金额：{formatCents(payment.unallocatedCents)} 元</div>
            )}
          </div>
        ),
      },
    ];
    return (
      <Modal
        title="回款详情"
        open={open}
        onCancel={onClose}
        footer={
          <div className="modal-actions">
            <Button onClick={onClose}>关闭</Button>
          </div>
        }
        width={640}
      >
        <Descriptions column={2} size="small" bordered items={items} />
      </Modal>
    );
  }

  const dealOptions = deals.map((item) => ({
    value: item.deal.id,
    label: `${item.deal.name}（${item.customerName}，未收 ${formatCents(item.outstandingCents)} 元）`,
  }));

  return (
    <Modal
      title={isEdit ? '编辑回款' : '登记回款'}
      open={open}
      onCancel={handleClose}
      footer={null}
      width={640}
      mask={{ closable: !submitting }}
    >
      {errorMessage !== null && (
        <Alert type="error" showIcon role="alert" title={errorMessage} className="modal-alert" />
      )}
      {dealsError !== null && (
        <Alert type="error" showIcon role="alert" title={dealsError} className="modal-alert" />
      )}
      <Form<PaymentFormValues>
        form={form}
        name="paymentForm"
        layout="vertical"
        requiredMark={false}
        onFinish={handleFinish}
      >
        <div className="ui-form-grid">
          <Form.Item label="所属客户">
            <Input aria-label="所属客户" value={customerName} disabled />
          </Form.Item>
          <Form.Item
            label="所属成交单"
            name="dealId"
            rules={[{ required: true, message: '请选择所属成交单' }]}
            extra={isEdit ? '回款记录不可更换所属成交单' : undefined}
          >
            <Select
              showSearch
              optionFilterProp="label"
              loading={dealsLoading}
              disabled={dealLocked}
              placeholder="请选择生效成交单"
              options={
                isEdit && payment !== null
                  ? [{ value: payment.dealId, label: payment.dealName }]
                  : dealOptions
              }
              notFoundContent={dealsLoading ? '加载中…' : '暂无可登记的生效成交单'}
            />
          </Form.Item>
          <Form.Item
            label="回款日期"
            name="paymentDate"
            rules={[
              { required: true, message: '请选择回款日期' },
              {
                validator: (_, value: unknown) => {
                  if (typeof value !== 'string' || value === '') {
                    return Promise.resolve();
                  }
                  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
                    return Promise.reject(new Error('回款日期格式不正确（应为 YYYY-MM-DD）'));
                  }
                  if (value > today) {
                    return Promise.reject(new Error('回款日期不得晚于今天'));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Input type="date" max={today} />
          </Form.Item>
          <Form.Item
            label="回款金额"
            name="amountYuan"
            extra={
              selectedDealId !== undefined || isEdit
                ? `当前最多可登记回款 ${formatCents(maxAmountCents)} 元`
                : '金额最多保留两位小数'
            }
            rules={[
              { required: true, message: '请输入回款金额' },
              {
                validator: (_, value: unknown) => {
                  const text = typeof value === 'string' ? value.trim() : '';
                  if (text === '') {
                    return Promise.resolve();
                  }
                  let cents: number;
                  try {
                    cents = parseYuanToCents(text);
                  } catch (error) {
                    return Promise.reject(
                      new Error(error instanceof Error ? error.message : '金额格式不正确'),
                    );
                  }
                  if (cents <= 0) {
                    return Promise.reject(new Error('回款金额必须大于 0'));
                  }
                  if (selectedDealId !== undefined || isEdit) {
                    if (cents > maxAmountCents) {
                      return Promise.reject(
                        new Error(`当前最多可登记回款 ${formatCents(maxAmountCents)} 元`),
                      );
                    }
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Input inputMode="decimal" placeholder="0.00" addonAfter="元" />
          </Form.Item>
          <Form.Item
            label="回款方式"
            name="method"
            rules={[{ required: true, message: '请选择回款方式' }]}
          >
            <Select
              placeholder="请选择回款方式"
              options={PAYMENT_METHOD_OPTIONS.map((option) => ({ ...option }))}
            />
          </Form.Item>
          <Form.Item
            label="流水号/凭证号"
            name="referenceNo"
            rules={[{ max: 100, message: '流水号/凭证号不能超过 100 个字符' }]}
          >
            <Input maxLength={100} placeholder="如银行流水号、收据号（选填）" />
          </Form.Item>
        </div>
        <Form.Item label="凭证附件">
          <Input aria-label="凭证附件" value="" disabled placeholder="暂不支持上传（P1 功能）" />
        </Form.Item>
        <Form.Item
          label="备注"
          name="remark"
          rules={[{ max: 500, message: '备注不能超过 500 个字符' }]}
        >
          <Input.TextArea
            rows={3}
            maxLength={500}
            showCount
            placeholder="如“客户分两笔转入”（选填）"
          />
        </Form.Item>
        <div className="modal-actions">
          <Button onClick={handleClose} disabled={submitting}>
            取消
          </Button>
          <Button type="primary" htmlType="submit" loading={submitting}>
            保存
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
