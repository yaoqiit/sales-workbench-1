import { App as AntdApp, Alert, Button, Form, Input, Modal } from 'antd';
import { useState } from 'react';
import { ApiClientError } from '../api';
import { useAuth } from '../auth/AuthContext';

interface ChangePasswordFormValues {
  oldPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface ChangePasswordModalProps {
  open: boolean;
  onClose(): void;
}

function getErrorField(details: unknown): string | undefined {
  if (typeof details === 'object' && details !== null && 'field' in details) {
    const field = (details as { field?: unknown }).field;
    return typeof field === 'string' ? field : undefined;
  }
  return undefined;
}

export function ChangePasswordModal({ open, onClose }: ChangePasswordModalProps) {
  const { changePassword } = useAuth();
  const { message } = AntdApp.useApp();
  const [form] = Form.useForm<ChangePasswordFormValues>();
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleClose = () => {
    if (submitting) {
      return;
    }
    form.resetFields();
    setErrorMessage(null);
    onClose();
  };

  const handleFinish = async (values: ChangePasswordFormValues) => {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await changePassword(values.oldPassword, values.newPassword);
      message.success('密码修改成功，其他设备上的登录已失效');
      form.resetFields();
      onClose();
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === 'INVALID_OLD_PASSWORD') {
          form.setFields([{ name: 'oldPassword', errors: [error.message] }]);
        } else {
          const field = getErrorField(error.details);
          if (field === 'oldPassword' || field === 'newPassword') {
            form.setFields([{ name: field, errors: [error.message] }]);
          } else {
            setErrorMessage(error.message);
          }
        }
      } else {
        setErrorMessage('修改密码失败，请稍后重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal title="修改密码" open={open} onCancel={handleClose} footer={null}>
      {errorMessage !== null && (
        <Alert type="error" showIcon role="alert" title={errorMessage} className="modal-alert" />
      )}
      <Form<ChangePasswordFormValues>
        form={form}
        name="changePassword"
        layout="vertical"
        requiredMark={false}
        onFinish={handleFinish}
      >
        <Form.Item
          label="原密码"
          name="oldPassword"
          rules={[{ required: true, message: '请输入原密码' }]}
        >
          <Input.Password autoComplete="current-password" placeholder="请输入原密码" />
        </Form.Item>
        <Form.Item
          label="新密码"
          name="newPassword"
          rules={[
            { required: true, message: '请输入新密码' },
            { min: 8, message: '密码长度至少为 8 个字符' },
            { max: 128, message: '密码长度不能超过 128 个字符' },
            {
              validator: (_, value: unknown) => {
                if (typeof value === 'string' && value.length > 0 && value.trim().length === 0) {
                  return Promise.reject(new Error('密码不能全为空格'));
                }
                if (
                  typeof value === 'string' &&
                  value.length >= 8 &&
                  value === form.getFieldValue('oldPassword')
                ) {
                  return Promise.reject(new Error('新密码不能与原密码相同'));
                }
                return Promise.resolve();
              },
            },
          ]}
        >
          <Input.Password autoComplete="new-password" placeholder="请输入新密码（至少 8 位）" />
        </Form.Item>
        <Form.Item
          label="确认新密码"
          name="confirmPassword"
          dependencies={['newPassword']}
          rules={[
            { required: true, message: '请再次输入新密码' },
            {
              validator: (_, value: unknown) => {
                if (typeof value === 'string' && value !== form.getFieldValue('newPassword')) {
                  return Promise.reject(new Error('两次输入的新密码不一致'));
                }
                return Promise.resolve();
              },
            },
          ]}
        >
          <Input.Password autoComplete="new-password" placeholder="请再次输入新密码" />
        </Form.Item>
        <div className="modal-actions">
          <Button onClick={handleClose} disabled={submitting}>
            取消
          </Button>
          <Button type="primary" htmlType="submit" loading={submitting}>
            确认修改
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
