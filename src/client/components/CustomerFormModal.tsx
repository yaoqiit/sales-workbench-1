import { App as AntdApp, Alert, Button, Form, Input, Modal, Select } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import type {
  CustomerDuplicateCheckData,
  CustomerFormInput,
  CustomerUpdateFormInput,
} from '../../shared/api';
import type {
  Customer,
  CustomerIntention,
  CustomerSource,
  CustomerStage,
  CustomerType,
  Tag,
} from '../../shared/domain';
import {
  CUSTOMER_CREATE_STAGE_OPTIONS,
  CUSTOMER_INTENTION_OPTIONS,
  CUSTOMER_SOURCE_OPTIONS,
  CUSTOMER_STAGE_LABELS,
  CUSTOMER_STAGE_OPTIONS,
  CUSTOMER_TYPE_OPTIONS,
} from '../../shared/labels';
import { ApiClientError, customerApi, tagApi } from '../api';

interface CustomerFormValues {
  name: string;
  type: CustomerType;
  stage: CustomerStage;
  intention: CustomerIntention;
  source: CustomerSource;
  industry?: string;
  lostReason?: string;
  remark?: string;
  tagIds?: number[];
}

export interface CustomerFormModalProps {
  open: boolean;
  /** 传入表示编辑，不传表示新建 */
  customer?: Customer | null;
  initialTags?: readonly Tag[];
  onClose(): void;
  onSaved(customer: Customer): void;
}

const FIELD_NAMES: ReadonlyArray<keyof CustomerFormValues> = [
  'name',
  'type',
  'stage',
  'intention',
  'source',
  'industry',
  'lostReason',
  'remark',
  'tagIds',
];

function getErrorField(details: unknown): string | undefined {
  if (typeof details === 'object' && details !== null && 'field' in details) {
    const field = (details as { field?: unknown }).field;
    return typeof field === 'string' ? field : undefined;
  }
  return undefined;
}

function DuplicateHint({ data }: { data: CustomerDuplicateCheckData }) {
  return (
    <div className="customer-duplicate-hint">
      <p>系统发现以下可能重复的信息，仍要保存吗？</p>
      {data.nameMatches.length > 0 && (
        <p>同名客户：{data.nameMatches.map((item) => item.name).join('、')}</p>
      )}
      {data.phoneMatches.length > 0 && (
        <p>
          相同联系人手机号：
          {data.phoneMatches
            .map((item) => `${item.customerName} / ${item.contactName}（${item.phone}）`)
            .join('、')}
        </p>
      )}
    </div>
  );
}

export function CustomerFormModal({
  open,
  customer = null,
  initialTags = [],
  onClose,
  onSaved,
}: CustomerFormModalProps) {
  const { message, modal } = AntdApp.useApp();
  const [form] = Form.useForm<CustomerFormValues>();
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [tagsLoading, setTagsLoading] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [creatingTag, setCreatingTag] = useState(false);
  const stage = Form.useWatch('stage', form);
  const editing = customer !== null;

  useEffect(() => {
    if (!open) {
      return;
    }
    setErrorMessage(null);
    setNewTagName('');
    if (customer !== null) {
      form.setFieldsValue({
        name: customer.name,
        type: customer.type,
        stage: customer.stage,
        intention: customer.intention,
        source: customer.source,
        industry: customer.industry,
        lostReason: customer.lostReason ?? '',
        remark: customer.remark,
        tagIds: initialTags.map((tag) => tag.id),
      });
    } else {
      form.resetFields();
      form.setFieldsValue({
        name: '',
        type: 'enterprise',
        stage: 'potential',
        intention: 'medium',
        source: 'other',
        industry: '',
        lostReason: '',
        remark: '',
        tagIds: [],
      });
    }
  }, [open, customer, initialTags, form]);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    setTagsLoading(true);
    tagApi
      .list()
      .then((list) => {
        if (!cancelled) {
          setTags(list);
        }
      })
      .catch(() => {
        if (!cancelled) {
          message.error('标签加载失败，可稍后重试');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setTagsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, message]);

  const stageOptions = useMemo<
    Array<{ value: CustomerStage; label: string; disabled?: boolean }>
  >(() => {
    if (!editing || customer === null) {
      return CUSTOMER_CREATE_STAGE_OPTIONS.map((option) => ({ ...option }));
    }
    if (customer.stage === 'won') {
      return [{ value: 'won', label: CUSTOMER_STAGE_LABELS.won, disabled: true }];
    }
    return CUSTOMER_STAGE_OPTIONS.map((option) => ({ ...option }));
  }, [editing, customer]);

  const tagOptions = useMemo(() => {
    const merged = new Map<number, string>();
    for (const tag of initialTags) {
      merged.set(tag.id, tag.name);
    }
    for (const tag of tags) {
      merged.set(tag.id, tag.name);
    }
    return Array.from(merged.entries()).map(([value, label]) => ({ value, label }));
  }, [initialTags, tags]);

  const handleClose = () => {
    if (submitting) {
      return;
    }
    form.resetFields();
    setErrorMessage(null);
    onClose();
  };

  const handleAddTag = async () => {
    const name = newTagName.trim();
    if (name === '') {
      message.warning('请输入标签名称');
      return;
    }
    if (name.length > 50) {
      message.warning('标签名称不能超过 50 个字符');
      return;
    }
    setCreatingTag(true);
    try {
      const created = await tagApi.create(name);
      setTags((previous) =>
        previous.some((tag) => tag.id === created.id) ? previous : [...previous, created],
      );
      const current = form.getFieldValue('tagIds');
      const selected: number[] = Array.isArray(current) ? (current as number[]) : [];
      if (!selected.includes(created.id)) {
        form.setFieldsValue({ tagIds: [...selected, created.id] });
      }
      setNewTagName('');
      message.success(`标签「${created.name}」已添加`);
    } catch (error) {
      message.error(error instanceof ApiClientError ? error.message : '新增标签失败，请稍后重试');
    } finally {
      setCreatingTag(false);
    }
  };

  const confirmDuplicate = (data: CustomerDuplicateCheckData): Promise<boolean> =>
    new Promise((resolve) => {
      modal.confirm({
        title: '可能重复',
        content: <DuplicateHint data={data} />,
        okText: '仍然保存',
        cancelText: '返回修改',
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });

  const handleFinish = async (values: CustomerFormValues) => {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const duplicate = await customerApi.checkDuplicates({
        name: values.name.trim(),
        excludeCustomerId: editing ? customer.id : undefined,
      });
      if (duplicate.possibleDuplicate) {
        const confirmed = await confirmDuplicate(duplicate);
        if (!confirmed) {
          setSubmitting(false);
          return;
        }
      }
      const payload: CustomerFormInput = {
        name: values.name.trim(),
        type: values.type,
        stage: values.stage,
        intention: values.intention,
        source: values.source,
        industry: values.industry ?? '',
        remark: values.remark ?? '',
        lostReason: values.stage === 'lost' ? (values.lostReason ?? '').trim() : null,
        tagIds: values.tagIds ?? [],
      };
      const saved = editing
        ? await customerApi.update(customer.id, payload as CustomerUpdateFormInput)
        : await customerApi.create(payload);
      message.success(editing ? '客户信息已更新' : '客户创建成功');
      form.resetFields();
      onSaved(saved);
    } catch (error) {
      if (error instanceof ApiClientError) {
        const field = getErrorField(error.details);
        if (field !== undefined && (FIELD_NAMES as readonly string[]).includes(field)) {
          form.setFields([{ name: field as keyof CustomerFormValues, errors: [error.message] }]);
        } else {
          setErrorMessage(error.message);
        }
      } else {
        setErrorMessage(editing ? '保存客户失败，请稍后重试' : '创建客户失败，请稍后重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={editing ? '编辑客户' : '新建客户'}
      open={open}
      onCancel={handleClose}
      footer={null}
      width={640}
      mask={{ closable: !submitting }}
    >
      {errorMessage !== null && (
        <Alert type="error" showIcon role="alert" title={errorMessage} className="modal-alert" />
      )}
      <Form<CustomerFormValues>
        form={form}
        name="customerForm"
        layout="vertical"
        requiredMark={false}
        onFinish={handleFinish}
      >
        <div className="ui-form-grid">
          <Form.Item
            label="客户名称"
            name="name"
            rules={[
              { required: true, whitespace: true, message: '请输入客户名称' },
              { max: 100, message: '客户名称不能超过 100 个字符' },
            ]}
          >
            <Input placeholder="请输入客户名称（企业全称或个人姓名）" maxLength={100} />
          </Form.Item>
          <Form.Item
            label="客户类型"
            name="type"
            rules={[{ required: true, message: '请选择客户类型' }]}
          >
            <Select options={CUSTOMER_TYPE_OPTIONS.map((option) => ({ ...option }))} />
          </Form.Item>
          <Form.Item
            label="客户阶段"
            name="stage"
            rules={[{ required: true, message: '请选择客户阶段' }]}
            extra={
              editing && customer.stage === 'won'
                ? '客户存在生效成交单，阶段锁定为已成交'
                : undefined
            }
          >
            <Select
              options={stageOptions}
              disabled={editing && customer.stage === 'won'}
              placeholder="请选择客户阶段"
            />
          </Form.Item>
          <Form.Item
            label="意向等级"
            name="intention"
            rules={[{ required: true, message: '请选择意向等级' }]}
          >
            <Select options={CUSTOMER_INTENTION_OPTIONS.map((option) => ({ ...option }))} />
          </Form.Item>
          <Form.Item
            label="客户来源"
            name="source"
            rules={[{ required: true, message: '请选择客户来源' }]}
          >
            <Select options={CUSTOMER_SOURCE_OPTIONS.map((option) => ({ ...option }))} />
          </Form.Item>
          <Form.Item label="所属行业" name="industry">
            <Input placeholder="请输入所属行业（选填）" />
          </Form.Item>
        </div>

        <Form.Item label="标签" name="tagIds">
          <Select
            mode="multiple"
            allowClear
            loading={tagsLoading}
            placeholder="请选择标签（选填）"
            options={tagOptions}
            optionFilterProp="label"
          />
        </Form.Item>
        <div className="customer-tag-create">
          <Input
            aria-label="新建标签名称"
            placeholder="输入新标签名称"
            maxLength={50}
            value={newTagName}
            onChange={(event) => setNewTagName(event.target.value)}
            onPressEnter={(event) => {
              event.preventDefault();
              void handleAddTag();
            }}
          />
          <Button onClick={() => void handleAddTag()} loading={creatingTag}>
            新增标签
          </Button>
        </div>

        {stage === 'lost' && (
          <Form.Item
            label="流失原因"
            name="lostReason"
            rules={[
              {
                validator: (_, value: unknown) => {
                  const text = typeof value === 'string' ? value.trim() : '';
                  if (text === '') {
                    return Promise.reject(new Error('阶段为流失时必须填写流失原因'));
                  }
                  if (text.length > 500) {
                    return Promise.reject(new Error('流失原因不能超过 500 个字符'));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Input.TextArea
              rows={2}
              maxLength={500}
              showCount
              placeholder="请输入流失原因（必填）"
            />
          </Form.Item>
        )}

        <Form.Item
          label="备注"
          name="remark"
          rules={[{ max: 1000, message: '备注不能超过 1000 个字符' }]}
        >
          <Input.TextArea
            rows={3}
            maxLength={1000}
            showCount
            placeholder="客户整体背景信息（选填）"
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
