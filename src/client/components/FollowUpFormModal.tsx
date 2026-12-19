import { Alert, App as AntdApp, Button, Form, Input, Modal, Select } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import type {
  CustomerOption,
  DealOption,
  FollowUp,
  FollowUpFormInput,
  FollowUpUpdateFormInput,
} from '../../shared/api';
import type { FollowUpMethod } from '../../shared/domain';
import {
  CUSTOMER_STAGE_LABELS,
  FOLLOW_UP_METHOD_OPTIONS,
} from '../../shared/labels';
import { ApiClientError, customerApi, followUpApi } from '../api';
import {
  formatDateTimeInput,
  getCurrentDateTimeInput,
  shanghaiDateTimeInputToIso,
} from '../format';

export interface FollowUpFormModalProps {
  open: boolean;
  /** 固定所属客户；不传时可在弹窗内选择客户 */
  customerId?: number;
  customerName?: string;
  /** 传入表示编辑，不传表示新增 */
  followUp?: FollowUp | null;
  onClose(): void;
  onSaved?(followUp: FollowUp): void;
}

interface FollowUpFormValues {
  customerId?: number;
  followUpAt: string;
  method: FollowUpMethod;
  content: string;
  feedback?: string;
  nextFollowUpDate?: string;
  dealId?: number;
}

type FollowUpFieldName =
  | 'customerId'
  | 'followUpAt'
  | 'method'
  | 'content'
  | 'feedback'
  | 'nextFollowUpDate'
  | 'dealId';

const FIELD_NAMES: readonly FollowUpFieldName[] = [
  'customerId',
  'followUpAt',
  'method',
  'content',
  'feedback',
  'nextFollowUpDate',
  'dealId',
];

function getErrorField(details: unknown): string | undefined {
  if (typeof details === 'object' && details !== null && 'field' in details) {
    const field = (details as { field?: unknown }).field;
    return typeof field === 'string' ? field : undefined;
  }
  return undefined;
}

function mapServerField(field: string | undefined): FollowUpFieldName | undefined {
  return FIELD_NAMES.find((name) => name === field);
}

export function FollowUpFormModal({
  open,
  customerId,
  customerName,
  followUp = null,
  onClose,
  onSaved,
}: FollowUpFormModalProps) {
  const { message } = AntdApp.useApp();
  const [form] = Form.useForm<FollowUpFormValues>();
  const [maxDateTimeInput, setMaxDateTimeInput] = useState(() => getCurrentDateTimeInput());
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [deals, setDeals] = useState<DealOption[]>([]);
  const [dealsLoading, setDealsLoading] = useState(false);
  const [dealsError, setDealsError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isEdit = followUp !== null;
  const lockedCustomerId = followUp?.customerId ?? customerId;
  const isCustomerLocked = lockedCustomerId !== undefined;
  const selectedCustomerId = Form.useWatch('customerId', form);
  const activeCustomerId = lockedCustomerId ?? selectedCustomerId;
  const selectedFollowUpAt = Form.useWatch('followUpAt', form);
  const minNextFollowUpDate =
    typeof selectedFollowUpAt === 'string' && selectedFollowUpAt.length >= 10
      ? selectedFollowUpAt.slice(0, 10)
      : undefined;

  const resolvedCustomerName = useMemo(() => {
    if (customerName !== undefined && customerName !== '') {
      return customerName;
    }
    if (followUp !== null) {
      const matched = customers.find((item) => item.id === followUp.customerId);
      if (matched !== undefined) {
        return matched.name;
      }
    }
    if (lockedCustomerId !== undefined) {
      const matched = customers.find((item) => item.id === lockedCustomerId);
      if (matched !== undefined) {
        return matched.name;
      }
    }
    return lockedCustomerId === undefined ? '' : `客户 #${lockedCustomerId}`;
  }, [customerName, customers, followUp, lockedCustomerId]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setMaxDateTimeInput(getCurrentDateTimeInput());
    setErrorMessage(null);
    setDealsError(null);
    setDeals([]);
    form.resetFields();
    if (followUp !== null) {
      form.setFieldsValue({
        customerId: followUp.customerId,
        followUpAt: formatDateTimeInput(followUp.followUpAt),
        method: followUp.method,
        content: followUp.content,
        feedback: followUp.feedback,
        nextFollowUpDate: followUp.nextFollowUpDate ?? '',
        dealId: followUp.dealId ?? undefined,
      });
    } else {
      form.setFieldsValue({
        customerId: customerId,
        followUpAt: maxDateTimeInput,
        method: 'phone',
        content: '',
        feedback: '',
        nextFollowUpDate: '',
        dealId: undefined,
      });
    }
  }, [open, followUp, customerId, form, maxDateTimeInput]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const needsCustomerList =
      !isCustomerLocked || (customerName === undefined && followUp === null);
    if (!needsCustomerList) {
      setCustomers([]);
      setCustomersLoading(false);
      return;
    }
    let cancelled = false;
    setCustomersLoading(true);
    customerApi
      .options()
      .then((list) => {
        if (!cancelled) {
          setCustomers(list);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof ApiClientError ? error.message : '加载客户列表失败，请稍后重试',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setCustomersLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, isCustomerLocked, customerName, followUp]);

  useEffect(() => {
    if (!open || activeCustomerId === undefined) {
      setDeals([]);
      setDealsLoading(false);
      setDealsError(null);
      return;
    }
    let cancelled = false;
    setDealsLoading(true);
    setDealsError(null);
    customerApi
      .listDeals(activeCustomerId)
      .then((list) => {
        if (!cancelled) {
          setDeals(
            list.map((item) => ({
              id: item.deal.id,
              name: item.deal.name,
              customerId: item.deal.customerId,
              customerName: item.customerName,
              dealDate: item.deal.dealDate,
              amountCents: item.deal.amountCents,
            })),
          );
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDeals([]);
          setDealsError(
            error instanceof ApiClientError ? error.message : '加载成交单失败，请稍后重试',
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
  }, [open, activeCustomerId]);

  const handleClose = () => {
    if (submitting) {
      return;
    }
    form.resetFields();
    setErrorMessage(null);
    onClose();
  };

  const handleValuesChange = (changed: Partial<FollowUpFormValues>) => {
    if (changed.customerId !== undefined || 'customerId' in changed) {
      form.setFieldsValue({ dealId: undefined });
    }
  };

  const handleFinish = async (values: FollowUpFormValues) => {
    const targetCustomerId = lockedCustomerId ?? values.customerId;
    if (targetCustomerId === undefined) {
      form.setFields([{ name: 'customerId', errors: ['请选择客户'] }]);
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    const payload: FollowUpFormInput = {
      followUpAt: shanghaiDateTimeInputToIso(values.followUpAt),
      method: values.method,
      content: values.content.trim(),
      feedback: (values.feedback ?? '').trim(),
      nextFollowUpDate:
        values.nextFollowUpDate !== undefined && values.nextFollowUpDate.trim() !== ''
          ? values.nextFollowUpDate.trim()
          : null,
      dealId: values.dealId ?? null,
    };
    try {
      let saved: FollowUp;
      if (followUp !== null) {
        const updatePayload: FollowUpUpdateFormInput = payload;
        saved = await followUpApi.update(followUp.id, updatePayload);
        message.success('跟进记录已更新');
      } else {
        saved = await followUpApi.create(targetCustomerId, payload);
        message.success('跟进记录已保存');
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
        setErrorMessage(isEdit ? '更新跟进记录失败，请稍后重试' : '保存跟进记录失败，请稍后重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const customerOptions = customers.map((item) => ({
    value: item.id,
    label: `${item.name}（${CUSTOMER_STAGE_LABELS[item.stage]}）`,
  }));
  const dealOptions = deals.map((item) => ({
    value: item.id,
    label: `${item.name}（${item.dealDate}）`,
  }));

  return (
    <Modal
      title={isEdit ? '编辑跟进记录' : '写跟进'}
      open={open}
      onCancel={handleClose}
      footer={null}
      width={680}
      mask={{ closable: !submitting }}
    >
      {errorMessage !== null && (
        <Alert type="error" showIcon role="alert" title={errorMessage} className="modal-alert" />
      )}
      {dealsError !== null && (
        <Alert type="warning" showIcon role="alert" title={dealsError} className="modal-alert" />
      )}
      <Form<FollowUpFormValues>
        form={form}
        name="followUpForm"
        layout="vertical"
        requiredMark={false}
        onFinish={handleFinish}
        onValuesChange={handleValuesChange}
      >
        <div className="ui-form-grid">
          {isCustomerLocked ? (
            <Form.Item label="所属客户">
              <Input aria-label="所属客户" value={resolvedCustomerName} disabled />
            </Form.Item>
          ) : (
            <Form.Item
              label="所属客户"
              name="customerId"
              rules={[{ required: true, message: '请选择客户' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                loading={customersLoading}
                placeholder="请选择客户"
                options={customerOptions}
                notFoundContent={customersLoading ? '加载中…' : '暂无可选客户'}
              />
            </Form.Item>
          )}
          <Form.Item
            label="跟进方式"
            name="method"
            rules={[{ required: true, message: '请选择跟进方式' }]}
          >
            <Select
              placeholder="请选择跟进方式"
              options={FOLLOW_UP_METHOD_OPTIONS.map((option) => ({ ...option }))}
            />
          </Form.Item>
          <Form.Item
            label="跟进时间"
            name="followUpAt"
            rules={[
              { required: true, message: '请选择跟进时间' },
              {
                validator: (_, value: unknown) => {
                  if (typeof value !== 'string' || value.trim() === '') {
                    return Promise.resolve();
                  }
                  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value.trim())) {
                    return Promise.reject(new Error('跟进时间格式不正确'));
                  }
                  if (value.trim() > maxDateTimeInput) {
                    return Promise.reject(new Error('跟进时间不得晚于当前时间'));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Input type="datetime-local" max={maxDateTimeInput} step={60} />
          </Form.Item>
          <Form.Item
            label="下次跟进时间"
            name="nextFollowUpDate"
            extra="填写后将替换客户当前的下次跟进时间；留空表示不再提醒。"
            rules={[
              {
                validator: (_, value: unknown) => {
                  if (typeof value !== 'string' || value.trim() === '') {
                    return Promise.resolve();
                  }
                  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
                    return Promise.reject(new Error('下次跟进时间格式不正确（应为 YYYY-MM-DD）'));
                  }
                  if (minNextFollowUpDate !== undefined && value.trim() < minNextFollowUpDate) {
                    return Promise.reject(new Error('下次跟进时间不得早于跟进日期'));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Input type="date" min={minNextFollowUpDate} />
          </Form.Item>
        </div>
        <Form.Item
          label="跟进内容"
          name="content"
          rules={[
            { required: true, whitespace: true, message: '请输入跟进内容' },
            { max: 2000, message: '跟进内容不能超过 2000 个字符' },
          ]}
        >
          <Input.TextArea
            rows={4}
            maxLength={2000}
            showCount
            placeholder="记录本次沟通要点、客户需求、异议及下一步安排"
          />
        </Form.Item>
        <div className="ui-form-grid">
          <Form.Item
            label="客户反馈/意向变化"
            name="feedback"
            rules={[{ max: 500, message: '客户反馈不能超过 500 个字符' }]}
          >
            <Input.TextArea
              rows={2}
              maxLength={500}
              showCount
              placeholder="如“要求补充报价”“进入内部审批”（选填）"
            />
          </Form.Item>
          <Form.Item
            label="关联成交单"
            name="dealId"
            extra="仅可关联当前客户名下的生效成交单（选填）。"
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              loading={dealsLoading}
              disabled={activeCustomerId === undefined || dealsLoading}
              placeholder={
                activeCustomerId === undefined
                  ? '请先选择客户'
                  : deals.length === 0 && !dealsLoading
                    ? '当前客户暂无可关联的生效成交单'
                    : '选择关联成交单（选填）'
              }
              options={dealOptions}
            />
          </Form.Item>
        </div>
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
