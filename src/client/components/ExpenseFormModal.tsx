import { Alert, App as AntdApp, Button, Form, Input, Modal, Select } from 'antd';
import { useEffect, useState } from 'react';
import type {
  CustomerOption,
  DealOption,
  ExpenseFormInput,
  ExpenseListItem,
  ExpenseUpdateFormInput,
} from '../../shared/api';
import type { ExpenseCategory, ExpensePayer, ReimbursementStatus } from '../../shared/domain';
import {
  EXPENSE_CATEGORY_OPTIONS,
  EXPENSE_PAYER_OPTIONS,
  REIMBURSEMENT_STATUS_OPTIONS,
} from '../../shared/labels';
import { formatCentsInput, parseYuanToCents } from '../../shared/money';
import { ApiClientError, customerApi, dealApi, expenseApi } from '../api';
import { getTodayDateOnly } from '../format';

export interface ExpenseFormModalProps {
  open: boolean;
  /** 传入表示编辑，不传表示新增 */
  expense?: ExpenseListItem | null;
  initialCustomerId?: number;
  initialDealId?: number;
  /** 锁定客户，不允许在弹窗内更改（例如从客户详情进入） */
  lockCustomer?: boolean;
  onClose(): void;
  onSaved?(expense: ExpenseListItem): void;
}

interface ExpenseFormValues {
  expenseDate: string;
  category: ExpenseCategory;
  amountYuan: string;
  description: string;
  customerId?: number;
  dealId?: number;
  payer: ExpensePayer;
  reimbursementStatus: ReimbursementStatus;
  merchant?: string;
  remark?: string;
}

type ExpenseFieldName =
  | 'expenseDate'
  | 'category'
  | 'amountYuan'
  | 'description'
  | 'customerId'
  | 'dealId'
  | 'payer'
  | 'reimbursementStatus'
  | 'merchant'
  | 'remark';

const FIELD_NAMES: readonly ExpenseFieldName[] = [
  'expenseDate',
  'category',
  'amountYuan',
  'description',
  'customerId',
  'dealId',
  'payer',
  'reimbursementStatus',
  'merchant',
  'remark',
];

function getErrorField(details: unknown): string | undefined {
  if (typeof details === 'object' && details !== null && 'field' in details) {
    const field = (details as { field?: unknown }).field;
    return typeof field === 'string' ? field : undefined;
  }
  return undefined;
}

function mapServerField(field: string | undefined): ExpenseFieldName | undefined {
  if (field === 'amountCents') {
    return 'amountYuan';
  }
  return FIELD_NAMES.find((name) => name === field);
}

export function ExpenseFormModal({
  open,
  expense = null,
  initialCustomerId,
  initialDealId,
  lockCustomer = false,
  onClose,
  onSaved,
}: ExpenseFormModalProps) {
  const { message } = AntdApp.useApp();
  const [form] = Form.useForm<ExpenseFormValues>();
  const today = getTodayDateOnly();
  const isEdit = expense !== null;
  const lockedCustomerId = lockCustomer ? (expense?.customerId ?? initialCustomerId) : undefined;
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [deals, setDeals] = useState<DealOption[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const selectedCustomerId = Form.useWatch('customerId', form);
  const payerValue = Form.useWatch('payer', form) ?? 'personal_advance';

  useEffect(() => {
    if (!open) {
      return;
    }
    setErrorMessage(null);
    setOptionsError(null);
    form.resetFields();
    if (expense !== null) {
      form.setFieldsValue({
        expenseDate: expense.expenseDate,
        category: expense.category,
        amountYuan: formatCentsInput(expense.amountCents),
        description: expense.description,
        customerId: lockedCustomerId ?? expense.customerId ?? undefined,
        dealId: expense.dealId ?? undefined,
        payer: expense.payer,
        reimbursementStatus: expense.reimbursementStatus,
        merchant: expense.merchant,
        remark: expense.remark,
      });
    } else {
      form.setFieldsValue({
        expenseDate: today,
        category: 'business_entertainment',
        amountYuan: '',
        description: '',
        customerId: lockedCustomerId ?? initialCustomerId,
        dealId: initialDealId,
        payer: 'personal_advance',
        reimbursementStatus: 'pending',
        merchant: '',
        remark: '',
      });
    }
  }, [open, expense, lockedCustomerId, initialCustomerId, initialDealId, today, form]);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    setOptionsLoading(true);
    setOptionsError(null);
    Promise.all([customerApi.options(), dealApi.options()])
      .then(([customerList, dealList]) => {
        if (cancelled) {
          return;
        }
        let nextCustomers = customerList;
        let nextDeals = dealList;
        if (expense !== null && expense.customerId !== null) {
          if (!nextCustomers.some((item) => item.id === expense.customerId)) {
            nextCustomers = [
              ...nextCustomers,
              {
                id: expense.customerId,
                name: expense.customerName ?? `客户 #${expense.customerId}`,
                stage: 'won',
                intention: 'medium',
              },
            ];
          }
        }
        if (expense !== null && expense.dealId !== null) {
          if (!nextDeals.some((item) => item.id === expense.dealId)) {
            nextDeals = [
              ...nextDeals,
              {
                id: expense.dealId,
                name: expense.dealName ?? `成交单 #${expense.dealId}`,
                customerId: expense.customerId ?? 0,
                customerName: expense.customerName ?? '',
                dealDate: '',
                amountCents: expense.amountCents,
              },
            ];
          }
        }
        setCustomers(nextCustomers);
        setDeals(nextDeals);
        if (expense === null && initialDealId !== undefined) {
          const deal = nextDeals.find((item) => item.id === initialDealId);
          const currentCustomerId = form.getFieldValue('customerId') as number | undefined;
          if (deal !== undefined && currentCustomerId === undefined) {
            form.setFieldsValue({ customerId: deal.customerId, dealId: initialDealId });
          }
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setCustomers([]);
          setDeals([]);
          setOptionsError(
            error instanceof ApiClientError ? error.message : '加载客户与成交单选项失败，请稍后重试',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setOptionsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, expense, initialDealId, form]);

  const handleClose = () => {
    if (submitting) {
      return;
    }
    form.resetFields();
    setErrorMessage(null);
    onClose();
  };

  const handleValuesChange = (changed: Partial<ExpenseFormValues>) => {
    if ('payer' in changed) {
      form.setFieldValue(
        'reimbursementStatus',
        changed.payer === 'personal_advance' ? 'pending' : 'not_required',
      );
    }
    if ('customerId' in changed) {
      const nextCustomerId = changed.customerId;
      const currentDealId = form.getFieldValue('dealId') as number | undefined;
      if (currentDealId !== undefined) {
        const deal = deals.find((item) => item.id === currentDealId);
        if (
          nextCustomerId === undefined ||
          deal === undefined ||
          deal.customerId !== nextCustomerId
        ) {
          form.setFieldValue('dealId', undefined);
        }
      }
    }
  };

  const handleFinish = async (values: ExpenseFormValues) => {
    setSubmitting(true);
    setErrorMessage(null);
    let amountCents: number;
    try {
      amountCents = parseYuanToCents(values.amountYuan);
    } catch (error) {
      setSubmitting(false);
      form.setFields([
        {
          name: 'amountYuan',
          errors: [error instanceof Error ? error.message : '金额格式不正确'],
        },
      ]);
      return;
    }
    const payer = values.payer;
    const reimbursementStatus: ReimbursementStatus =
      payer === 'personal_advance'
        ? (values.reimbursementStatus ?? 'pending')
        : 'not_required';
    const payload: ExpenseFormInput = {
      expenseDate: values.expenseDate,
      category: values.category,
      amountCents,
      description: values.description.trim(),
      customerId: values.customerId ?? null,
      dealId: values.customerId === undefined ? null : (values.dealId ?? null),
      payer,
      reimbursementStatus,
      merchant: (values.merchant ?? '').trim(),
      remark: (values.remark ?? '').trim(),
    };
    try {
      let saved: ExpenseListItem;
      if (expense !== null) {
        const updatePayload: ExpenseUpdateFormInput = payload;
        saved = await expenseApi.update(expense.id, updatePayload);
        message.success('费用记录已更新');
      } else {
        saved = await expenseApi.create(payload);
        message.success('费用记录已保存');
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
        setErrorMessage(isEdit ? '更新费用记录失败，请稍后重试' : '保存费用记录失败，请稍后重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const customerOptions = customers.map((item) => ({ value: item.id, label: item.name }));
  const filteredDeals = deals.filter((item) =>
    selectedCustomerId === undefined
      ? expense !== null && expense.dealId === item.id
      : item.customerId === selectedCustomerId ||
        (expense !== null && expense.dealId === item.id && expense.customerId === selectedCustomerId),
  );
  const dealOptions = filteredDeals.map((item) => ({
    value: item.id,
    label: item.customerName === '' ? item.name : `${item.name}（${item.customerName}）`,
  }));
  const reuseOptions = REIMBURSEMENT_STATUS_OPTIONS.filter((option) =>
    payerValue === 'personal_advance'
      ? option.value !== 'not_required'
      : option.value === 'not_required',
  );

  return (
    <Modal
      title={isEdit ? '编辑费用' : '新增费用'}
      open={open}
      onCancel={handleClose}
      footer={null}
      width={700}
      mask={{ closable: !submitting }}
    >
      {errorMessage !== null && (
        <Alert type="error" showIcon role="alert" title={errorMessage} className="modal-alert" />
      )}
      {optionsError !== null && (
        <Alert
          type="warning"
          showIcon
          role="alert"
          title={optionsError}
          className="modal-alert"
        />
      )}
      <Form<ExpenseFormValues>
        form={form}
        name="expenseForm"
        layout="vertical"
        requiredMark={false}
        onFinish={handleFinish}
        onValuesChange={handleValuesChange}
      >
        <div className="ui-form-grid">
          <Form.Item
            label="费用日期"
            name="expenseDate"
            rules={[
              { required: true, message: '请选择费用日期' },
              {
                validator: (_, value: unknown) => {
                  if (typeof value !== 'string' || value === '') {
                    return Promise.resolve();
                  }
                  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
                    return Promise.reject(new Error('费用日期格式不正确（应为 YYYY-MM-DD）'));
                  }
                  if (value > today) {
                    return Promise.reject(new Error('费用日期不得晚于今天'));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Input type="date" max={today} />
          </Form.Item>
          <Form.Item
            label="费用类别"
            name="category"
            rules={[{ required: true, message: '请选择费用类别' }]}
          >
            <Select
              placeholder="请选择费用类别"
              options={EXPENSE_CATEGORY_OPTIONS.map((option) => ({ ...option }))}
            />
          </Form.Item>
          <Form.Item
            label="费用金额"
            name="amountYuan"
            extra="金额最多保留两位小数"
            rules={[
              { required: true, message: '请输入费用金额' },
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
                    return Promise.reject(new Error('费用金额必须大于 0'));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Input inputMode="decimal" placeholder="0.00" addonAfter="元" />
          </Form.Item>
          <Form.Item
            label="支付方"
            name="payer"
            rules={[{ required: true, message: '请选择支付方' }]}
          >
            <Select
              placeholder="请选择支付方"
              options={EXPENSE_PAYER_OPTIONS.map((option) => ({ ...option }))}
            />
          </Form.Item>
          <Form.Item
            label="报销状态"
            name="reimbursementStatus"
            rules={[{ required: true, message: '请选择报销状态' }]}
            extra={
              payerValue === 'personal_advance'
                ? '个人垫付费用可选择待报销或已报销'
                : '个人自费或公司直付固定为无需报销'
            }
          >
            <Select
              disabled={payerValue !== 'personal_advance'}
              options={reuseOptions.map((option) => ({ ...option }))}
            />
          </Form.Item>
          <Form.Item
            label="商家/收款方"
            name="merchant"
            rules={[{ max: 100, message: '商家/收款方不能超过 100 个字符' }]}
          >
            <Input maxLength={100} placeholder="如餐厅、酒店、打印店（选填）" />
          </Form.Item>
        </div>
        <Form.Item
          label="费用说明"
          name="description"
          rules={[
            { required: true, whitespace: true, message: '请输入费用说明' },
            { max: 200, message: '费用说明不能超过 200 个字符' },
          ]}
        >
          <Input maxLength={200} showCount placeholder="如“请客户张总午餐”“上海出差高铁票”" />
        </Form.Item>
        <div className="ui-form-grid">
          <Form.Item
            label="关联客户"
            name="customerId"
            extra={lockedCustomerId !== undefined ? '当前费用归属客户不可更改' : '选填，不关联则作为公共费用'}
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              loading={optionsLoading}
              disabled={lockedCustomerId !== undefined}
              placeholder="选择关联客户（选填）"
              options={customerOptions}
              notFoundContent={optionsLoading ? '加载中…' : '暂无可选客户'}
            />
          </Form.Item>
          <Form.Item
            label="关联成交单"
            name="dealId"
            extra="关联成交单前必须先选择该成交单所属客户；选填。"
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              loading={optionsLoading}
              disabled={optionsLoading || selectedCustomerId === undefined}
              placeholder={
                selectedCustomerId === undefined ? '请先选择客户' : '选择关联成交单（选填）'
              }
              options={dealOptions}
              notFoundContent={optionsLoading ? '加载中…' : '当前客户暂无可关联的生效成交单'}
            />
          </Form.Item>
        </div>
        <Form.Item
          label="备注"
          name="remark"
          rules={[{ max: 500, message: '备注不能超过 500 个字符' }]}
        >
          <Input.TextArea
            rows={2}
            maxLength={500}
            showCount
            placeholder="补充费用背景、参与人等信息（选填）"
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
