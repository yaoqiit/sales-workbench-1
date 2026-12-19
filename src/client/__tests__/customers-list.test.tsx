// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { authSuccess, mockFetch, type MockRequest } from '../test/authMock';
import {
  TEST_CONTACT,
  TEST_TAG,
  makeCustomer,
  makeListData,
  makeListItem,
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

function visibleOptionElements(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option',
    ),
  );
}

async function openSelect(user: UserEvent, label: string): Promise<void> {
  await user.click(screen.getByLabelText(label));
  await waitFor(() => {
    expect(visibleOptionElements().length).toBeGreaterThan(0);
  });
}

async function chooseOption(user: UserEvent, label: string, optionText: string): Promise<void> {
  await openSelect(user, label);
  const target = visibleOptionElements().find(
    (element) => (element.getAttribute('title') ?? element.textContent?.trim()) === optionText,
  );
  if (target === undefined) {
    throw new Error(`未找到下拉选项: ${optionText}`);
  }
  await user.click(target);
}

function lastRequest(requests: MockRequest[], prefix: string): MockRequest | undefined {
  return [...requests]
    .reverse()
    .find((request) => request.url.startsWith(prefix) || request.url === prefix);
}

function listUrl(request: MockRequest | undefined): URL {
  if (request === undefined) {
    throw new Error('未找到客户列表请求');
  }
  return new URL(request.url, 'http://localhost');
}

describe('客户列表页', () => {
  it('展示客户列表列与数据，支持关键词搜索', async () => {
    const user = userEvent.setup();
    const customerA = makeCustomer();
    const customerB = makeCustomer({
      id: 2,
      name: '明月商贸',
      stage: 'potential',
      intention: 'medium',
      source: 'online',
      lastFollowUpAt: null,
      nextFollowUpDate: null,
    });
    const searchResult = makeCustomer({ id: 3, name: '李四公司', source: 'exhibition' });
    const requests: MockRequest[] = [];
    mockFetch((request) => {
      requests.push(request);
      if (request.url === '/api/auth/me') return authSuccess();
      if (request.url === '/api/tags') return okBody([TEST_TAG]);
      if (request.url.startsWith('/api/customers')) {
        const url = new URL(request.url, 'http://localhost');
        if (url.searchParams.get('keyword') === '李四') {
          return okBody(makeListData([makeListItem(searchResult)]));
        }
        return okBody(
          makeListData(
            [makeListItem(customerA, [TEST_TAG], TEST_CONTACT), makeListItem(customerB)],
            25,
            Number(url.searchParams.get('page') ?? '1'),
            Number(url.searchParams.get('pageSize') ?? '20'),
          ),
        );
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers');

    expect(await screen.findByText('星河科技')).toBeInTheDocument();
    for (const title of [
      '客户名称',
      '类型',
      '阶段',
      '意向等级',
      '来源',
      '标签',
      '最后跟进时间',
      '下次跟进时间',
      '操作',
    ]) {
      expect(screen.getByRole('columnheader', { name: title })).toBeInTheDocument();
    }
    expect(screen.queryByRole('columnheader', { name: '累计成交' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: '累计回款' })).not.toBeInTheDocument();
    expect(screen.getByText('明月商贸')).toBeInTheDocument();
    expect(screen.getAllByText('企业').length).toBeGreaterThan(0);
    expect(screen.getByText('跟进中')).toBeInTheDocument();
    expect(screen.getByText('转介绍')).toBeInTheDocument();
    expect(screen.getByText('重点')).toBeInTheDocument();
    expect(screen.getByText('2026-12-17 11:00')).toBeInTheDocument();
    expect(screen.getByText('2026-12-20')).toBeInTheDocument();
    expect(screen.getByText('共 25 条')).toBeInTheDocument();

    const searchInput = screen.getByLabelText('搜索客户');
    await user.type(searchInput, '李四{Enter}');
    expect(await screen.findByText('李四公司')).toBeInTheDocument();
    await waitFor(() => {
      expect(listUrl(lastRequest(requests, '/api/customers')).searchParams.get('keyword')).toBe(
        '李四',
      );
    });
    await waitFor(() => {
      expect(screen.queryByText('星河科技')).not.toBeInTheDocument();
    });
  });

  it('阶段筛选项不含已成交，筛选、排序与分页会更新查询参数', async () => {
    const user = userEvent.setup();
    const customer = makeCustomer();
    const requests: MockRequest[] = [];
    mockFetch((request) => {
      requests.push(request);
      if (request.url === '/api/auth/me') return authSuccess();
      if (request.url === '/api/tags') return okBody([TEST_TAG]);
      if (request.url.startsWith('/api/customers')) {
        const url = new URL(request.url, 'http://localhost');
        return okBody(
          makeListData(
            [makeListItem(customer, [TEST_TAG], TEST_CONTACT)],
            25,
            Number(url.searchParams.get('page') ?? '1'),
            Number(url.searchParams.get('pageSize') ?? '20'),
          ),
        );
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers');
    await screen.findByText('星河科技');

    await openSelect(user, '筛选客户阶段');
    const stageOptions = visibleOptionElements().map(
      (element) => element.getAttribute('title') ?? element.textContent?.trim() ?? '',
    );
    expect(stageOptions).toEqual(['潜在', '跟进中', '暂停', '流失']);
    expect(stageOptions).not.toContain('已成交');
    const lostOption = visibleOptionElements().find(
      (element) => (element.getAttribute('title') ?? element.textContent?.trim()) === '流失',
    );
    expect(lostOption).toBeDefined();
    await user.click(lostOption!);

    await waitFor(() => {
      expect(listUrl(lastRequest(requests, '/api/customers')).searchParams.get('stage')).toBe(
        'lost',
      );
    });

    await chooseOption(user, '筛选意向等级', '高');
    await chooseOption(user, '筛选客户来源', '展会');
    await chooseOption(user, '筛选标签', '重点');
    await chooseOption(user, '排序方式', '创建时间（新→旧）');

    await waitFor(() => {
      const url = listUrl(lastRequest(requests, '/api/customers'));
      expect(url.searchParams.get('stage')).toBe('lost');
      expect(url.searchParams.get('intention')).toBe('high');
      expect(url.searchParams.get('source')).toBe('exhibition');
      expect(url.searchParams.get('tagId')).toBe('1');
      expect(url.searchParams.get('sortBy')).toBe('createdAt');
      expect(url.searchParams.get('sortOrder')).toBe('desc');
      expect(url.searchParams.get('page')).toBe('1');
      expect(url.searchParams.get('pageSize')).toBe('20');
    });

    const pageTwo = document.querySelector<HTMLElement>('.ant-pagination-item-2');
    expect(pageTwo).not.toBeNull();
    const pageTwoLink = pageTwo?.querySelector<HTMLElement>('a') ?? pageTwo;
    await user.click(pageTwoLink!);
    await waitFor(() => {
      expect(listUrl(lastRequest(requests, '/api/customers')).searchParams.get('page')).toBe('2');
    });
  });

  it('新建客户校验、阶段入口限制、重复提示后仍可保存', async () => {
    const user = userEvent.setup();
    const requests: MockRequest[] = [];
    const items: ReturnType<typeof makeListItem>[] = [];
    mockFetch((request) => {
      requests.push(request);
      if (request.url === '/api/auth/me') return authSuccess();
      if (request.url === '/api/tags') return okBody([TEST_TAG]);
      if (request.url.startsWith('/api/customers') && request.method === 'GET') {
        return okBody(makeListData(items));
      }
      if (request.url === '/api/customers/duplicate-check' && request.method === 'POST') {
        return okBody({
          possibleDuplicate: true,
          nameMatches: [{ id: 9, name: '星河科技', stage: 'potential' }],
          phoneMatches: [],
        });
      }
      if (request.url === '/api/customers' && request.method === 'POST') {
        const body = request.body as Record<string, unknown>;
        const created = makeCustomer({
          id: 10,
          name: String(body.name),
          stage: (body.stage as ReturnType<typeof makeCustomer>['stage']) ?? 'potential',
        });
        items.push(makeListItem(created));
        return okBody(created);
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers');
    expect(await screen.findByText('暂无客户')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: '新建客户' })[0]!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('新建客户')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /保\s*存/ }));
    expect(await within(dialog).findByText('请输入客户名称')).toBeInTheDocument();
    expect(requests.some((request) => request.url === '/api/customers/duplicate-check')).toBe(
      false,
    );

    await user.type(within(dialog).getByLabelText('客户名称'), '星河科技');
    await user.click(within(dialog).getByLabelText('客户阶段'));
    await waitFor(() => {
      expect(visibleOptionElements().length).toBeGreaterThan(0);
    });
    const createStageOptions = visibleOptionElements().map(
      (element) => element.textContent?.trim() ?? '',
    );
    expect(createStageOptions).toEqual(['潜在', '跟进中', '暂停']);
    expect(createStageOptions).not.toContain('已成交');
    const potentialOption = visibleOptionElements().find(
      (element) => (element.getAttribute('title') ?? element.textContent?.trim()) === '潜在',
    );
    expect(potentialOption).toBeDefined();
    await user.click(potentialOption!);

    await user.click(within(dialog).getByRole('button', { name: /保\s*存/ }));
    expect((await screen.findAllByText('可能重复')).length).toBeGreaterThan(0);
    expect(screen.getByText('同名客户：星河科技')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '仍然保存' }));

    await waitFor(() => {
      const createRequest = requests.find(
        (request) => request.url === '/api/customers' && request.method === 'POST',
      );
      expect(createRequest).toBeDefined();
      expect(createRequest?.body).toEqual({
        name: '星河科技',
        type: 'enterprise',
        stage: 'potential',
        intention: 'medium',
        source: 'other',
        industry: '',
        remark: '',
        lostReason: null,
        tagIds: [],
      });
    });
    expect(await screen.findByText('客户创建成功')).toBeInTheDocument();
    expect(await screen.findByText('星河科技')).toBeInTheDocument();
  });

  it('编辑客户阶段为流失时强制填写流失原因', async () => {
    const user = userEvent.setup();
    const customer = makeCustomer();
    let current = makeListItem(customer, [TEST_TAG], TEST_CONTACT);
    const requests: MockRequest[] = [];
    mockFetch((request) => {
      requests.push(request);
      if (request.url === '/api/auth/me') return authSuccess();
      if (request.url === '/api/tags') return okBody([TEST_TAG]);
      if (request.url.startsWith('/api/customers') && request.method === 'GET') {
        return okBody(makeListData([current]));
      }
      if (request.url === '/api/customers/duplicate-check' && request.method === 'POST') {
        return okBody({ possibleDuplicate: false, nameMatches: [], phoneMatches: [] });
      }
      if (request.url === '/api/customers/1' && request.method === 'PATCH') {
        const body = request.body as Record<string, unknown>;
        const updated = makeCustomer({
          stage: 'lost',
          lostReason: typeof body.lostReason === 'string' ? body.lostReason : null,
        });
        current = makeListItem(updated, [TEST_TAG], TEST_CONTACT);
        return okBody(updated);
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers');
    const cell = await screen.findByText('星河科技');
    const row = cell.closest('tr');
    expect(row).not.toBeNull();
    await user.click(within(row!).getByRole('button', { name: /编\s*辑/ }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('编辑客户')).toBeInTheDocument();
    await chooseOption(user, '客户阶段', '流失');
    await user.click(within(dialog).getByRole('button', { name: /保\s*存/ }));
    expect(await within(dialog).findByText('阶段为流失时必须填写流失原因')).toBeInTheDocument();
    expect(
      requests.some((request) => request.url === '/api/customers/1' && request.method === 'PATCH'),
    ).toBe(false);

    await user.type(within(dialog).getByLabelText('流失原因'), '价格原因');
    await user.click(within(dialog).getByRole('button', { name: /保\s*存/ }));
    await waitFor(() => {
      const patchRequest = requests.find(
        (request) => request.url === '/api/customers/1' && request.method === 'PATCH',
      );
      expect(patchRequest?.body).toMatchObject({ stage: 'lost', lostReason: '价格原因' });
    });
    expect(await screen.findByText('客户信息已更新')).toBeInTheDocument();
  });

  it('归档需二次确认，已归档视图可恢复客户', async () => {
    const user = userEvent.setup();
    const activeCustomer = makeCustomer();
    const archivedCustomer = makeCustomer({ archivedAt: '2026-12-18T02:00:00.000Z' });
    let activeItems = [makeListItem(activeCustomer, [TEST_TAG], TEST_CONTACT)];
    let archivedItems: ReturnType<typeof makeListItem>[] = [];
    const requests: MockRequest[] = [];
    mockFetch((request) => {
      requests.push(request);
      if (request.url === '/api/auth/me') return authSuccess();
      if (request.url === '/api/tags') return okBody([TEST_TAG]);
      if (request.url.startsWith('/api/customers') && request.method === 'GET') {
        const url = new URL(request.url, 'http://localhost');
        return okBody(
          makeListData(url.searchParams.get('archived') === 'true' ? archivedItems : activeItems),
        );
      }
      if (request.url === '/api/customers/1/archive' && request.method === 'POST') {
        activeItems = [];
        archivedItems = [makeListItem(archivedCustomer, [TEST_TAG], TEST_CONTACT)];
        return okBody(archivedCustomer);
      }
      if (request.url === '/api/customers/1/restore' && request.method === 'POST') {
        activeItems = [makeListItem(activeCustomer, [TEST_TAG], TEST_CONTACT)];
        archivedItems = [];
        return okBody(activeCustomer);
      }
      throw new Error(`未预期的请求: ${request.method} ${request.url}`);
    });
    renderAt('/customers');
    const cell = await screen.findByText('星河科技');
    const row = cell.closest('tr');
    await user.click(within(row!).getByRole('button', { name: /归\s*档/ }));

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
    expect(await screen.findByText('暂无客户')).toBeInTheDocument();

    await user.click(screen.getByText('已归档'));
    await waitFor(() => {
      expect(listUrl(lastRequest(requests, '/api/customers')).searchParams.get('archived')).toBe(
        'true',
      );
    });
    const archivedCell = await screen.findByText('星河科技');
    const archivedRow = archivedCell.closest('tr');
    await user.click(within(archivedRow!).getByRole('button', { name: /恢\s*复/ }));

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
    expect(await screen.findByText('暂无已归档客户')).toBeInTheDocument();
  });
});
