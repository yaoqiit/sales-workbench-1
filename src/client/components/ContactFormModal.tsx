import { App as AntdApp, Alert, Button, Form, Input, Modal, Switch } from 'antd';
import { useEffect, useState } from 'react';
import type { ContactDuplicateCheckData } from '../../shared/api';
import type { Contact } from '../../shared/domain';
import { ApiClientError, contactApi } from '../api';

interface ContactFormValues {
  name: string;
  phone?: string;
  wechat?: string;
  roleTitle?: string;
  isPrimary: boolean;
  remark?: string;
}

export interface ContactFormModalProps {
  open: boolean;
  customerId: number;
  /** 传入表示编辑，不传表示新增 */
  contact?: Contact | null;
  /** 新增且当前客户还没有联系人时，默认设为主要联系人 */
  defaultPrimary: boolean;
  onClose(): void;
  onSaved(contact: Contact): void;
}

const PHONE_PATTERN = /^1[3-9]\d{9}$/;
const FIELD_NAMES: ReadonlyArray<keyof ContactFormValues> = [
  'name',
  'phone',
  'wechat',
  'roleTitle',
  'isPrimary',
  'remark',
];

function getErrorField(details: unknown): string | undefined {
  if (typeof details === 'object' && details !== null && 'field' in details) {
    const field = (details as { field?: unknown }).field;
    return typeof field === 'string' ? field : undefined;
  }
  return undefined;
}

function ContactDuplicateHint({ data }: { data: ContactDuplicateCheckData }) {
  return (
    <div className="customer-duplicate-hint">
      <p>该手机号已存在，可能重复，仍要保存吗？</p>
      {data.sameCustomerMatches.length > 0 && (
        <p>
          本客户下已有联系人：
          {data.sameCustomerMatches.map((item) => item.contactName).join('、')}
        </p>
      )}
      {data.otherCustomerMatches.length > 0 && (
        <p>
          其他客户联系人：
          {data.otherCustomerMatches
            .map((item) => `${item.customerName} / ${item.contactName}`)
            .join('、')}
        </p>
      )}
    </div>
  );
}

export function ContactFormModal({
  open,
  customerId,
  contact = null,
  defaultPrimary,
  onClose,
  onSaved,
}: ContactFormModalProps) {
  const { message, modal } = AntdApp.useApp();
  const [form] = Form.useForm<ContactFormValues>();
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const editing = contact !== null;

  useEffect(() => {
    if (!open) {
      return;
    }
    setErrorMessage(null);
    if (contact !== null) {
      form.setFieldsValue({
        name: contact.name,
        phone: contact.phone ?? '',
        wechat: contact.wechat,
        roleTitle: contact.roleTitle,
        isPrimary: contact.isPrimary,
        remark: contact.remark,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({
        name: '',
        phone: '',
        wechat: '',
        roleTitle: '',
        isPrimary: defaultPrimary,
        remark: '',
      });
    }
  }, [open, contact, defaultPrimary, form]);

  const handleClose = () => {
    if (submitting) {
      return;
    }
    form.resetFields();
    setErrorMessage(null);
    onClose();
  };

  const confirmDuplicate = (data: ContactDuplicateCheckData): Promise<boolean> =>
    new Promise((resolve) => {
      modal.confirm({
        title: '手机号可能重复',
        content: <ContactDuplicateHint data={data} />,
        okText: '仍然保存',
        cancelText: '返回修改',
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });

  const handleFinish = async (values: ContactFormValues) => {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const name = values.name.trim();
      const phone = (values.phone ?? '').trim();
      if (phone !== '') {
        const duplicate = await contactApi.checkPhoneDuplicates({
          customerId,
          phone,
          excludeContactId: editing ? contact.id : undefined,
        });
        if (duplicate.possibleDuplicate) {
          const confirmed = await confirmDuplicate(duplicate);
          if (!confirmed) {
            setSubmitting(false);
            return;
          }
        }
      }
      const payload = {
        name,
        phone: phone === '' ? null : phone,
        wechat: (values.wechat ?? '').trim(),
        roleTitle: (values.roleTitle ?? '').trim(),
        isPrimary: values.isPrimary,
        remark: (values.remark ?? '').trim(),
      };
      const saved = editing
        ? await contactApi.update(contact.id, payload)
        : await contactApi.create(customerId, payload);
      message.success(editing ? '联系人已更新' : '联系人已新增');
      form.resetFields();
      onSaved(saved);
    } catch (error) {
      if (error instanceof ApiClientError) {
        const field = getErrorField(error.details);
        if (field !== undefined && (FIELD_NAMES as readonly string[]).includes(field)) {
          form.setFields([{ name: field as keyof ContactFormValues, errors: [error.message] }]);
        } else {
          setErrorMessage(error.message);
        }
      } else {
        setErrorMessage(editing ? '保存联系人失败，请稍后重试' : '新增联系人失败，请稍后重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={editing ? '编辑联系人' : '新增联系人'}
      open={open}
      onCancel={handleClose}
      footer={null}
      width={560}
      mask={{ closable: !submitting }}
    >
      {errorMessage !== null && (
        <Alert type="error" showIcon role="alert" title={errorMessage} className="modal-alert" />
      )}
      <Form<ContactFormValues>
        form={form}
        name="contactForm"
        layout="vertical"
        requiredMark={false}
        onFinish={handleFinish}
      >
        <div className="ui-form-grid">
          <Form.Item
            label="姓名"
            name="name"
            rules={[
              { required: true, whitespace: true, message: '请输入联系人姓名' },
              { max: 50, message: '联系人姓名不能超过 50 个字符' },
            ]}
          >
            <Input placeholder="请输入联系人姓名" maxLength={50} />
          </Form.Item>
          <Form.Item
            label="手机号"
            name="phone"
            rules={[
              {
                validator: (_, value: unknown) => {
                  if (typeof value !== 'string' || value.trim() === '') {
                    return Promise.resolve();
                  }
                  if (!PHONE_PATTERN.test(value.trim())) {
                    return Promise.reject(new Error('手机号格式不正确'));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Input placeholder="请输入 11 位手机号（选填）" maxLength={11} />
          </Form.Item>
          <Form.Item
            label="微信号"
            name="wechat"
            rules={[{ max: 100, message: '微信号不能超过 100 个字符' }]}
          >
            <Input placeholder="请输入微信号（选填）" maxLength={100} />
          </Form.Item>
          <Form.Item
            label="职务/角色"
            name="roleTitle"
            rules={[{ max: 100, message: '职务/角色不能超过 100 个字符' }]}
          >
            <Input placeholder="如采购负责人、老板、使用人（选填）" maxLength={100} />
          </Form.Item>
        </div>
        <Form.Item
          label="主要联系人"
          name="isPrimary"
          valuePropName="checked"
          extra="每个客户最多一个主要联系人，设置后其他联系人将自动取消主要标记。"
        >
          <Switch checkedChildren="是" unCheckedChildren="否" />
        </Form.Item>
        <Form.Item
          label="备注"
          name="remark"
          rules={[{ max: 500, message: '备注不能超过 500 个字符' }]}
        >
          <Input.TextArea rows={3} maxLength={500} showCount placeholder="备注信息（选填）" />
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
