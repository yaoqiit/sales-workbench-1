// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Contact, FollowUp } from '../../shared/domain';
import App from '../App';
import { authSuccess, mockFetch, type MockRequest } from '../test/authMock';
import {
  TEST_CONTACT,
  TEST_TAG,
  makeContact,
  makeCustomer,
  makeDetailData,
  okBody,
} from '../test/customers';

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

describe('客户详情页', () => {
  it('展示四个页签、概览基础信息、联系人与关键指标，以及跟进动态和费用', async () => {
    const user = userEvent.setup();
    const customer = makeCustomer();
    const contacts = [
      TEST_CONTACT,
      makeContact({
        id: 12,
        name: '李四',
        phone: '13900139000',
        wechat: 'lisiwx',
        roleTitle: '使用人',
        isPrimary: false,
        remark: '',
      }),
    ];
    const followUps: FollowUp[] = [
      {
        id: 31,
        accountId: 1,
        customerId: 1,
        dealId: null,
        followUpAt: '2026-12-18T02:00:00.000Z',
        method: 'phone',
        content: '沟通年度采购方案',
        feedback: '希望补充报价',
        nextFollowUpDate: '2026-12-20',
        createdAt: '2026-12-18T02:05:00.000Z',
        updatedAt: '2026-12-18T02:05:00.000Z',
      },
    ];
    const expenseItems = [
      {
        id: 41,
        accountId: 1,
        customerId: 1,
        dealId: null,
        expenseDate: '2026-12-10',
        category: 'gift' as const,
        amountCents: 36000,
        description: '签约伴手礼',
        payer: 'personal_advance' as const,
        reimbursementStatus: 'reimbursed' as const,
        merchant: '茶庄',
        remark: '',
        status: 'active' as const,
        voidedAt: null,
        createdAt: '2026-12-10T02:00:00.000Z',
        updatedAt: '2026-12-10T02:00:00.000Z',
        customerName: '星河科技',
        dealName: null,
      },
    ];
    mockFetch((request) => {
      if (request.url === '/api/auth/me') return authSuccess();
      if (request.url === '/api/customers/1' && request.method === 'GET') {
        return okBody(
          makeDetailData(customer, [TEST_TAG], contacts, {
            dealCount: 1,
            totalDealAmountCents: 123456,
            totalPaidCents: 50000,
            receivableCents: 73456,
            overdueCents: 1234,
            paymentStatus: 'overdue',
            associatedExpenseCents: 200,
            netContributionCents: 49800,
          }),
        );
      }
      if (request.url === '/api/customers/1/follow-ups' && request.method === 'GET') {
        return okBody(followUps);
      }
      if (request.url.startsWith('/api/expenses?') && request.method === 'GET') {
        return okBody({
          items: expenseItems,
          total: 1,
          page: 1,
          pageSize: 100,
          summary: {
            totalCents: 36000,
            attributedCents: 36000,
            unattributedCents: 0,
            pendingReimbursementCents: 0,
            totalCount: 1,
          },
        });
      }
      if (request.url === '/api/customers/1/deals' && request.method === 'GET') {
        return okBody([]);
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers/1');

    expect(await screen.findByRole('heading', { level: 1, name: '星河科技' })).toBeInTheDocument();
    for (const tab of ['概览', '跟进记录', '成交与回款', '费用']) {
      expect(screen.getByRole('tab', { name: tab })).toBeInTheDocument();
    }
    expect(screen.getByText('基础信息')).toBeInTheDocument();
    expect(screen.getByText('企业')).toBeInTheDocument();
    expect(screen.getByText('跟进中')).toBeInTheDocument();
    expect(screen.getByText('高')).toBeInTheDocument();
    expect(screen.getByText('转介绍')).toBeInTheDocument();
    expect(screen.getByText('制造业')).toBeInTheDocument();
    expect(screen.getByText('重点')).toBeInTheDocument();
    expect(screen.getByText('重点客户')).toBeInTheDocument();
    expect(screen.getByText('张三')).toBeInTheDocument();
    expect(screen.getByText('主要联系人')).toBeInTheDocument();
    expect(screen.getByText('13800138000')).toBeInTheDocument();
    expect(screen.getByText('李四')).toBeInTheDocument();
    expect(screen.getByText('13900139000')).toBeInTheDocument();

    expect(screen.getByText('关键指标')).toBeInTheDocument();
    for (const label of ['累计成交', '累计回款', '待收', '逾期', '累计费用']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText('1,234.56 元')).toBeInTheDocument();
    expect(screen.getByText('500.00 元')).toBeInTheDocument();
    expect(screen.getByText('734.56 元')).toBeInTheDocument();
    expect(screen.getByText('12.34 元')).toBeInTheDocument();
    expect(screen.getByText('2.00 元')).toBeInTheDocument();
    expect(screen.getByText(/净贡献 = 累计回款/)).toBeInTheDocument();
    expect(await screen.findByText('沟通年度采购方案')).toBeInTheDocument();
    expect(screen.getByText('客户反馈：希望补充报价')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: '跟进记录' }));
    expect(await screen.findByText('跟进记录（1）')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '写跟进' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: '成交与回款' }));
    expect(await screen.findByText('暂无成交单')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: '费用' }));
    expect(await screen.findByText('费用记录（1）')).toBeInTheDocument();
    expect(await screen.findByText('签约伴手礼')).toBeInTheDocument();
    expect(screen.queryByText(/后续会话实现/)).not.toBeInTheDocument();
  });

  it('新增联系人：手机号格式校验、重复提示后仍可保存且默认非主要联系人', async () => {
    const user = userEvent.setup();
    const customer = makeCustomer();
    let contacts: Contact[] = [TEST_CONTACT];
    const requests: MockRequest[] = [];
    mockFetch((request) => {
      requests.push(request);
      if (request.url === '/api/auth/me') return authSuccess();
      if (request.url === '/api/customers/1' && request.method === 'GET') {
        return okBody(makeDetailData(customer, [TEST_TAG], contacts));
      }
      if (request.url === '/api/contacts/duplicate-check' && request.method === 'POST') {
        const body = request.body as { phone?: string };
        if (body.phone === '13800138000') {
          return okBody({
            possibleDuplicate: true,
            sameCustomerMatches: [
              {
                customerId: 1,
                customerName: '星河科技',
                contactId: 11,
                contactName: '张三',
                phone: '13800138000',
              },
            ],
            otherCustomerMatches: [],
          });
        }
        return okBody({
          possibleDuplicate: false,
          sameCustomerMatches: [],
          otherCustomerMatches: [],
        });
      }
      if (request.url === '/api/customers/1/contacts' && request.method === 'POST') {
        const body = request.body as Record<string, unknown>;
        const created = makeContact({
          id: 12,
          name: String(body.name),
          phone: typeof body.phone === 'string' ? body.phone : null,
          wechat: String(body.wechat ?? ''),
          roleTitle: String(body.roleTitle ?? ''),
          isPrimary: Boolean(body.isPrimary),
          remark: String(body.remark ?? ''),
        });
        contacts = [...contacts, created];
        return okBody(created);
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers/1');
    await screen.findByRole('heading', { level: 1, name: '星河科技' });

    await user.click(screen.getByRole('button', { name: '新增联系人' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('新增联系人')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('姓名'), '李四');
    await user.type(within(dialog).getByLabelText('手机号'), '123');
    await user.click(within(dialog).getByRole('button', { name: /保\s*存/ }));
    expect(await within(dialog).findByText('手机号格式不正确')).toBeInTheDocument();
    expect(
      requests.some(
        (request) => request.url === '/api/customers/1/contacts' && request.method === 'POST',
      ),
    ).toBe(false);

    const phoneInput = within(dialog).getByLabelText('手机号');
    await user.clear(phoneInput);
    await user.type(phoneInput, '13800138000');
    await user.click(within(dialog).getByRole('button', { name: /保\s*存/ }));

    expect((await screen.findAllByText('手机号可能重复')).length).toBeGreaterThan(0);
    expect(screen.getByText('本客户下已有联系人：张三')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '仍然保存' }));

    await waitFor(() => {
      const createRequest = requests.find(
        (request) => request.url === '/api/customers/1/contacts' && request.method === 'POST',
      );
      expect(createRequest).toBeDefined();
      expect(createRequest?.body).toEqual({
        name: '李四',
        phone: '13800138000',
        wechat: '',
        roleTitle: '',
        isPrimary: false,
        remark: '',
      });
    });
    expect(await screen.findByText('联系人已新增')).toBeInTheDocument();
    expect(await screen.findByText('李四')).toBeInTheDocument();
    const liRow = screen.getByText('李四').closest('tr');
    const zhangRow = screen.getByText('张三').closest('tr');
    expect(liRow).not.toBeNull();
    expect(zhangRow).not.toBeNull();
    expect(within(liRow!).queryByText('主要联系人')).not.toBeInTheDocument();
    expect(within(zhangRow!).getByText('主要联系人')).toBeInTheDocument();
  });

  it('编辑联系人设为主要联系人后原主要联系人取消标记，删除联系人需二次确认', async () => {
    const user = userEvent.setup();
    const customer = makeCustomer();
    let contacts: Contact[] = [
      TEST_CONTACT,
      makeContact({
        id: 12,
        name: '李四',
        phone: '13900139000',
        wechat: 'lisiwx',
        roleTitle: '使用人',
        isPrimary: false,
        remark: '',
      }),
    ];
    const requests: MockRequest[] = [];
    mockFetch((request) => {
      requests.push(request);
      if (request.url === '/api/auth/me') return authSuccess();
      if (request.url === '/api/customers/1' && request.method === 'GET') {
        return okBody(makeDetailData(customer, [TEST_TAG], contacts));
      }
      if (request.url === '/api/contacts/duplicate-check' && request.method === 'POST') {
        return okBody({
          possibleDuplicate: false,
          sameCustomerMatches: [],
          otherCustomerMatches: [],
        });
      }
      if (request.url === '/api/contacts/12' && request.method === 'PATCH') {
        const body = request.body as Record<string, unknown>;
        const updated = makeContact({
          id: 12,
          name: String(body.name),
          phone: typeof body.phone === 'string' ? body.phone : null,
          wechat: String(body.wechat ?? ''),
          roleTitle: String(body.roleTitle ?? ''),
          isPrimary: Boolean(body.isPrimary),
          remark: String(body.remark ?? ''),
        });
        contacts = [makeContact({ ...TEST_CONTACT, isPrimary: false }), updated];
        return okBody(updated);
      }
      if (request.url === '/api/contacts/11' && request.method === 'DELETE') {
        contacts = contacts.filter((contact) => contact.id !== 11);
        return okBody({ deleted: true });
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers/1');
    await screen.findByRole('heading', { level: 1, name: '星河科技' });

    const liRow = (await screen.findByText('李四')).closest('tr');
    expect(liRow).not.toBeNull();
    await user.click(within(liRow!).getByRole('button', { name: /编\s*辑/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('编辑联系人')).toBeInTheDocument();
    const primarySwitch = within(dialog).getByRole('switch');
    expect(primarySwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(primarySwitch);
    await user.click(within(dialog).getByRole('button', { name: /保\s*存/ }));

    await waitFor(() => {
      const patchRequest = requests.find(
        (request) => request.url === '/api/contacts/12' && request.method === 'PATCH',
      );
      expect(patchRequest).toBeDefined();
      expect(patchRequest?.body).toMatchObject({
        name: '李四',
        phone: '13900139000',
        isPrimary: true,
      });
    });
    expect(await screen.findByText('联系人已更新')).toBeInTheDocument();
    await waitFor(() => {
      const liCell = screen.getByText('李四');
      const liUpdatedRow = liCell.closest('tr');
      expect(within(liUpdatedRow!).getByText('主要联系人')).toBeInTheDocument();
      const zhangCell = screen.getByText('张三');
      const zhangRow = zhangCell.closest('tr');
      expect(within(zhangRow!).queryByText('主要联系人')).not.toBeInTheDocument();
    });

    const zhangRow = screen.getByText('张三').closest('tr');
    await user.click(within(zhangRow!).getByRole('button', { name: /删\s*除/ }));
    expect((await screen.findAllByText('确认删除该联系人？')).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(
        requests.some(
          (request) => request.url === '/api/contacts/11' && request.method === 'DELETE',
        ),
      ).toBe(true);
    });
    expect(await screen.findByText('联系人已删除')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('张三')).not.toBeInTheDocument();
    });
  });

  it('详情页归档后展示已归档提示并禁用新增联系人，恢复后恢复可编辑', async () => {
    const user = userEvent.setup();
    const activeCustomer = makeCustomer();
    const archivedCustomer = makeCustomer({ archivedAt: '2026-12-18T02:00:00.000Z' });
    let archived = false;
    const requests: MockRequest[] = [];
    mockFetch((request) => {
      requests.push(request);
      if (request.url === '/api/auth/me') return authSuccess();
      if (request.url === '/api/customers/1' && request.method === 'GET') {
        return okBody(
          makeDetailData(archived ? archivedCustomer : activeCustomer, [TEST_TAG], [TEST_CONTACT]),
        );
      }
      if (request.url === '/api/customers/1/archive' && request.method === 'POST') {
        archived = true;
        return okBody(archivedCustomer);
      }
      if (request.url === '/api/customers/1/restore' && request.method === 'POST') {
        archived = false;
        return okBody(activeCustomer);
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers/1');
    await screen.findByRole('heading', { level: 1, name: '星河科技' });

    await user.click(screen.getByRole('button', { name: '归档客户' }));
    expect((await screen.findAllByText('确认归档该客户？')).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: '确认归档' }));
    await waitFor(() => {
      expect(
        requests.some(
          (request) => request.url === '/api/customers/1/archive' && request.method === 'POST',
        ),
      ).toBe(true);
    });
    expect(await screen.findByText('客户已归档')).toBeInTheDocument();
    expect(await screen.findByText('该客户已归档')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新增联系人' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /编\s*辑/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '恢复客户' }));
    expect((await screen.findAllByText('确认恢复该客户？')).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: '确认恢复' }));
    await waitFor(() => {
      expect(
        requests.some(
          (request) => request.url === '/api/customers/1/restore' && request.method === 'POST',
        ),
      ).toBe(true);
    });
    expect(await screen.findByText('客户已恢复')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('该客户已归档')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: '新增联系人' })).toBeEnabled();
  });
});
