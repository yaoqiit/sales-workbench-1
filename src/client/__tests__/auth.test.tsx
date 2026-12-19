// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { authFailure, authSuccess, mockFetch } from '../test/authMock';

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('登录、退出、修改密码与会话过期', () => {
  it('未登录访问受保护页面跳转登录页且不展示业务内容', async () => {
    mockFetch((request) => {
      if (request.url === '/api/auth/me') {
        return authFailure('UNAUTHENTICATED', '请先登录');
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers');
    expect(await screen.findByRole('heading', { level: 1, name: '登录' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: '客户' })).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('请输入用户名')).toBeInTheDocument();
  });

  it('会话过期时跳转登录页并提示重新登录', async () => {
    mockFetch((request) => {
      if (request.url === '/api/auth/me') {
        return authFailure('SESSION_EXPIRED', '登录已过期，请重新登录');
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers');
    expect(await screen.findByRole('heading', { level: 1, name: '登录' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('登录已过期，请重新登录');
  });

  it('正确登录后跳回原受保护页面并展示当前账号', async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch((request) => {
      if (request.url === '/api/auth/me') {
        return authFailure('UNAUTHENTICATED', '请先登录');
      }
      if (request.url === '/api/auth/login' && request.method === 'POST') {
        return authSuccess();
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers');
    await screen.findByRole('heading', { level: 1, name: '登录' });

    await user.type(screen.getByPlaceholderText('请输入用户名'), 'tester');
    await user.type(screen.getByPlaceholderText('请输入密码'), 'StrongPass123');
    await user.click(screen.getByRole('button', { name: /登\s*录/ }));

    expect(await screen.findByRole('heading', { level: 1, name: '客户' })).toBeInTheDocument();
    expect(screen.getByText('tester')).toBeInTheDocument();
    const loginCall = fetchMock.mock.calls.find(([input]) => String(input) === '/api/auth/login');
    expect(loginCall).toBeDefined();
    const init = loginCall?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({
      username: 'tester',
      password: 'StrongPass123',
    });
  });

  it('错误凭据登录停留在登录页并展示清晰错误提示', async () => {
    const user = userEvent.setup();
    mockFetch((request) => {
      if (request.url === '/api/auth/me') {
        return authFailure('UNAUTHENTICATED', '请先登录');
      }
      if (request.url === '/api/auth/login' && request.method === 'POST') {
        return authFailure('INVALID_CREDENTIALS', '用户名或密码错误');
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/login');
    await screen.findByRole('heading', { level: 1, name: '登录' });

    await user.type(screen.getByPlaceholderText('请输入用户名'), 'tester');
    await user.type(screen.getByPlaceholderText('请输入密码'), 'WrongPass123');
    await user.click(screen.getByRole('button', { name: /登\s*录/ }));

    expect(await screen.findByText('用户名或密码错误')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: '登录' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: '工作台' })).not.toBeInTheDocument();
  });

  it('已登录访问登录页自动跳转工作台', async () => {
    mockFetch((request) => {
      if (request.url === '/api/auth/me') {
        return authSuccess();
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/login');
    expect(await screen.findByRole('heading', { level: 1, name: '工作台' })).toBeInTheDocument();
  });

  it('点击退出登录后清除会话并返回登录页', async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch((request) => {
      if (request.url === '/api/auth/me') {
        return authSuccess();
      }
      if (request.url === '/api/auth/logout' && request.method === 'POST') {
        return { body: { ok: true, data: { loggedOut: true } } };
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/');
    await screen.findByRole('heading', { level: 1, name: '工作台' });
    expect(screen.getByText('tester')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '退出登录' }));
    expect(await screen.findByRole('heading', { level: 1, name: '登录' })).toBeInTheDocument();
    expect(screen.queryByText('tester')).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([input]) => String(input) === '/api/auth/logout')).toBe(true);
  });

  it('修改密码成功后关闭弹窗并提示其他会话失效', async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch((request) => {
      if (request.url === '/api/auth/me') {
        return authSuccess();
      }
      if (request.url === '/api/auth/change-password' && request.method === 'POST') {
        return { body: { ok: true, data: { changed: true } } };
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/');
    await screen.findByRole('heading', { level: 1, name: '工作台' });

    await user.click(screen.getByRole('button', { name: '修改密码' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByPlaceholderText('请输入原密码'), 'StrongPass123');
    await user.type(
      within(dialog).getByPlaceholderText('请输入新密码（至少 8 位）'),
      'NewStrongPass456',
    );
    await user.type(within(dialog).getByPlaceholderText('请再次输入新密码'), 'NewStrongPass456');
    await user.click(within(dialog).getByRole('button', { name: '确认修改' }));

    expect(await screen.findByText('密码修改成功，其他设备上的登录已失效')).toBeInTheDocument();
    const changeCall = fetchMock.mock.calls.find(
      ([input]) => String(input) === '/api/auth/change-password',
    );
    expect(changeCall).toBeDefined();
    const init = changeCall?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({
      oldPassword: 'StrongPass123',
      newPassword: 'NewStrongPass456',
    });
    await waitFor(() => {
      expect(within(dialog).getByPlaceholderText('请输入原密码')).toHaveValue('');
    });
  });

  it('原密码错误时在弹窗内展示字段错误且不关闭弹窗', async () => {
    const user = userEvent.setup();
    mockFetch((request) => {
      if (request.url === '/api/auth/me') {
        return authSuccess();
      }
      if (request.url === '/api/auth/change-password' && request.method === 'POST') {
        return {
          status: 400,
          body: {
            ok: false,
            error: {
              code: 'INVALID_OLD_PASSWORD',
              message: '原密码不正确',
              details: { field: 'oldPassword' },
            },
          },
        };
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/');
    await screen.findByRole('heading', { level: 1, name: '工作台' });

    await user.click(screen.getByRole('button', { name: '修改密码' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByPlaceholderText('请输入原密码'), 'WrongPass123');
    await user.type(
      within(dialog).getByPlaceholderText('请输入新密码（至少 8 位）'),
      'NewStrongPass456',
    );
    await user.type(within(dialog).getByPlaceholderText('请再次输入新密码'), 'NewStrongPass456');
    await user.click(within(dialog).getByRole('button', { name: '确认修改' }));

    expect(await within(dialog).findByText('原密码不正确')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
