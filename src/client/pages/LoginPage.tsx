import { Alert, Button, Card, Form, Input } from 'antd';
import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../api';
import { useAuth } from '../auth/AuthContext';
import { LoadingState } from '../components';

interface LoginFormValues {
  username: string;
  password: string;
}

interface LoginLocationState {
  from?: unknown;
  message?: unknown;
}

function resolveRedirectTarget(from: unknown): string {
  if (
    typeof from === 'string' &&
    from.startsWith('/') &&
    !from.startsWith('//') &&
    !from.startsWith('/login')
  ) {
    return from;
  }
  return '/';
}

export function LoginPage() {
  const { status, login } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const state = (location.state ?? null) as LoginLocationState | null;
  const reasonMessage = typeof state?.message === 'string' ? state.message : null;
  const redirectTarget = resolveRedirectTarget(state?.from);

  if (status === 'loading') {
    return (
      <div className="login-page">
        <LoadingState tip="正在验证登录状态" />
      </div>
    );
  }

  if (status === 'authenticated') {
    return <Navigate to={redirectTarget} replace />;
  }

  const handleFinish = async (values: LoginFormValues) => {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await login(values.username, values.password);
      navigate(redirectTarget, { replace: true });
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.code === 'INVALID_CREDENTIALS' ? '用户名或密码错误' : error.message);
      } else {
        setErrorMessage('登录失败，请稍后重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-page">
      <main className="login-panel">
        <div className="login-brand">
          <span className="app-brand-mark" aria-hidden="true">
            销
          </span>
          <div className="app-brand-text">
            <span className="app-brand-name">销售工作台</span>
            <span className="app-brand-sub">个人版</span>
          </div>
        </div>
        <Card className="login-card">
          <h1 className="ui-page-title login-title">登录</h1>
          <p className="login-desc">登录后管理客户、跟进、成交与回款</p>
          {reasonMessage !== null && (
            <Alert
              type="warning"
              showIcon
              role="alert"
              title={reasonMessage}
              className="login-alert"
            />
          )}
          {errorMessage !== null && (
            <Alert
              type="error"
              showIcon
              role="alert"
              title={errorMessage}
              className="login-alert"
            />
          )}
          <Form<LoginFormValues>
            name="login"
            layout="vertical"
            requiredMark={false}
            onFinish={handleFinish}
          >
            <Form.Item
              label="用户名"
              name="username"
              rules={[
                { required: true, whitespace: true, message: '请输入用户名' },
                { max: 50, message: '用户名不能超过 50 个字符' },
              ]}
            >
              <Input autoComplete="username" placeholder="请输入用户名" size="large" />
            </Form.Item>
            <Form.Item
              label="密码"
              name="password"
              rules={[{ required: true, message: '请输入密码' }]}
            >
              <Input.Password
                autoComplete="current-password"
                placeholder="请输入密码"
                size="large"
              />
            </Form.Item>
            <Button type="primary" htmlType="submit" block size="large" loading={submitting}>
              登录
            </Button>
          </Form>
        </Card>
      </main>
    </div>
  );
}
