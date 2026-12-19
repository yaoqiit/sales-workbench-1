import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  ContactDeleteData,
  ContactDuplicateCheckData,
  CustomerDetailData,
  CustomerDuplicateCheckData,
  CustomerListData,
} from '../../shared/api';
import type { Contact, Customer, Tag } from '../../shared/domain';
import { buildApp } from '../app';
import { createAccountWithPassword } from '../services/auth';
import type { TestEnv } from '../services/__tests__/helpers';
import { closeTestEnv, createTestEnv } from '../services/__tests__/helpers';

const PASSWORD = 'StrongPass123';

let env: TestEnv;
let app: FastifyInstance;
let cookie: string;
let otherCookie: string;

function getSessionCookie(headers: Record<string, unknown>): string {
  const raw = headers['set-cookie'];
  const first = Array.isArray(raw) ? String(raw[0] ?? '') : raw === undefined ? '' : String(raw);
  return first.split(';')[0] ?? '';
}

async function login(username: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: PASSWORD },
  });
  expect(response.statusCode).toBe(200);
  return getSessionCookie(response.headers as Record<string, unknown>);
}

beforeEach(async () => {
  env = createTestEnv();
  app = await buildApp({ db: env.db, clock: env.clock, clientDistDir: null });
  await createAccountWithPassword(env, { username: 'alice', password: PASSWORD });
  await createAccountWithPassword(env, { username: 'bob', password: PASSWORD });
  cookie = await login('alice');
  otherCookie = await login('bob');
});

afterEach(async () => {
  await app.close();
  closeTestEnv(env);
});

describe('客户、联系人与标签接口', () => {
  it('未登录访问业务接口返回 401 统一结构', async () => {
    const cases = [
      { method: 'GET' as const, url: '/api/customers' },
      { method: 'POST' as const, url: '/api/customers', payload: { name: '未登录客户' } },
      { method: 'GET' as const, url: '/api/customers/1' },
      { method: 'PATCH' as const, url: '/api/customers/1', payload: { name: '改名' } },
      { method: 'POST' as const, url: '/api/customers/duplicate-check', payload: { name: 'x' } },
      { method: 'GET' as const, url: '/api/customers/1/contacts' },
      { method: 'POST' as const, url: '/api/customers/1/contacts', payload: { name: '联系人' } },
      { method: 'PATCH' as const, url: '/api/contacts/1', payload: { name: '联系人' } },
      { method: 'DELETE' as const, url: '/api/contacts/1' },
      { method: 'POST' as const, url: '/api/contacts/duplicate-check', payload: { customerId: 1 } },
      { method: 'GET' as const, url: '/api/tags' },
      { method: 'POST' as const, url: '/api/tags', payload: { name: '标签' } },
    ];
    for (const testCase of cases) {
      const response = await app.inject(testCase);
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        ok: false,
        error: { code: 'UNAUTHENTICATED', message: '请先登录' },
      });
    }
  });

  it('客户 CRUD、列表查询、重复提示、标签、归档恢复与联系人接口完整可用', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/customers',
      headers: { cookie },
      payload: {
        name: '华东客户',
        type: 'enterprise',
        stage: 'following',
        intention: 'high',
        source: 'referral',
        industry: '制造业',
        remark: '重点客户',
      },
    });
    expect(createRes.statusCode).toBe(200);
    const created = (createRes.json() as { ok: true; data: Customer }).data;
    expect(created).toMatchObject({
      name: '华东客户',
      stage: 'following',
      intention: 'high',
      source: 'referral',
      industry: '制造业',
      archivedAt: null,
    });

    const wonRes = await app.inject({
      method: 'POST',
      url: '/api/customers',
      headers: { cookie },
      payload: { name: '已成交客户', stage: 'won' },
    });
    expect(wonRes.statusCode).toBe(400);
    expect(wonRes.json().error.code).toBe('VALIDATION_ERROR');

    const lostCreateRes = await app.inject({
      method: 'POST',
      url: '/api/customers',
      headers: { cookie },
      payload: { name: '新流失客户', stage: 'lost' },
    });
    expect(lostCreateRes.statusCode).toBe(400);

    const dupNameRes = await app.inject({
      method: 'POST',
      url: '/api/customers/duplicate-check',
      headers: { cookie },
      payload: { name: '华东客户' },
    });
    expect(dupNameRes.statusCode).toBe(200);
    const dupName = (dupNameRes.json() as { ok: true; data: CustomerDuplicateCheckData }).data;
    expect(dupName.possibleDuplicate).toBe(true);
    expect(dupName.nameMatches.map((item) => item.id)).toEqual([created.id]);

    const contactRes = await app.inject({
      method: 'POST',
      url: `/api/customers/${created.id}/contacts`,
      headers: { cookie },
      payload: {
        name: '王经理',
        phone: '13800138000',
        wechat: 'wangjl',
        roleTitle: '采购负责人',
        isPrimary: true,
      },
    });
    expect(contactRes.statusCode).toBe(200);
    const contact = (contactRes.json() as { ok: true; data: Contact }).data;
    expect(contact).toMatchObject({ name: '王经理', phone: '13800138000', isPrimary: true });

    const contactDupRes = await app.inject({
      method: 'POST',
      url: '/api/contacts/duplicate-check',
      headers: { cookie },
      payload: { customerId: created.id, phone: '13800138000' },
    });
    expect(contactDupRes.statusCode).toBe(200);
    const contactDup = (contactDupRes.json() as { ok: true; data: ContactDuplicateCheckData }).data;
    expect(contactDup.possibleDuplicate).toBe(true);
    expect(contactDup.sameCustomerMatches.map((item) => item.contactId)).toEqual([contact.id]);

    const badPhoneRes = await app.inject({
      method: 'POST',
      url: `/api/customers/${created.id}/contacts`,
      headers: { cookie },
      payload: { name: '错误手机号', phone: '12345' },
    });
    expect(badPhoneRes.statusCode).toBe(400);
    expect(badPhoneRes.json().error.code).toBe('VALIDATION_ERROR');

    const secondContactRes = await app.inject({
      method: 'POST',
      url: `/api/customers/${created.id}/contacts`,
      headers: { cookie },
      payload: { name: '李助理', phone: '13800138000', isPrimary: false },
    });
    expect(secondContactRes.statusCode).toBe(200);
    const secondContact = (secondContactRes.json() as { ok: true; data: Contact }).data;
    const setPrimaryRes = await app.inject({
      method: 'PATCH',
      url: `/api/contacts/${secondContact.id}`,
      headers: { cookie },
      payload: { isPrimary: true, roleTitle: '助理' },
    });
    expect(setPrimaryRes.statusCode).toBe(200);
    expect((setPrimaryRes.json() as { ok: true; data: Contact }).data.isPrimary).toBe(true);
    const contactsRes = await app.inject({
      method: 'GET',
      url: `/api/customers/${created.id}/contacts`,
      headers: { cookie },
    });
    const contacts = (contactsRes.json() as { ok: true; data: Contact[] }).data;
    expect(contacts.filter((item) => item.isPrimary).map((item) => item.id)).toEqual([
      secondContact.id,
    ]);

    const tagRes = await app.inject({
      method: 'POST',
      url: '/api/tags',
      headers: { cookie },
      payload: { name: '重点' },
    });
    expect(tagRes.statusCode).toBe(200);
    const tag = (tagRes.json() as { ok: true; data: Tag }).data;
    const dupTagRes = await app.inject({
      method: 'POST',
      url: '/api/tags',
      headers: { cookie },
      payload: { name: '重点' },
    });
    expect(dupTagRes.statusCode).toBe(409);
    expect(dupTagRes.json().error.code).toBe('TAG_EXISTS');
    const tagsRes = await app.inject({
      method: 'GET',
      url: '/api/tags',
      headers: { cookie },
    });
    expect((tagsRes.json() as { ok: true; data: Tag[] }).data.map((item) => item.name)).toEqual([
      '重点',
    ]);

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/customers/${created.id}`,
      headers: { cookie },
      payload: { intention: 'medium', tagIds: [tag.id] },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = (patchRes.json() as { ok: true; data: Customer }).data;
    expect(updated.intention).toBe('medium');

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/customers?keyword=${encodeURIComponent('王经理')}&stage=following&intention=medium&source=referral&tagId=${tag.id}&sortBy=createdAt&sortOrder=desc&page=1&pageSize=10`,
      headers: { cookie },
    });
    expect(listRes.statusCode).toBe(200);
    const list = (listRes.json() as { ok: true; data: CustomerListData }).data;
    expect(list.total).toBe(1);
    expect(list.page).toBe(1);
    expect(list.pageSize).toBe(10);
    expect(list.items[0]).toMatchObject({ id: created.id, name: '华东客户' });
    expect(list.items[0]?.tags.map((item) => item.name)).toEqual(['重点']);
    expect(list.items[0]?.primaryContact?.name).toBe('李助理');

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/customers/${created.id}`,
      headers: { cookie },
    });
    const detail = (detailRes.json() as { ok: true; data: CustomerDetailData }).data;
    expect(detail.customer.id).toBe(created.id);
    expect(detail.tags.map((item) => item.name)).toEqual(['重点']);
    expect(detail.contacts).toHaveLength(2);

    const lostPatch = await app.inject({
      method: 'PATCH',
      url: `/api/customers/${created.id}`,
      headers: { cookie },
      payload: { stage: 'lost' },
    });
    expect(lostPatch.statusCode).toBe(400);
    expect(lostPatch.json().error.message).toContain('流失原因');
    const lostOk = await app.inject({
      method: 'PATCH',
      url: `/api/customers/${created.id}`,
      headers: { cookie },
      payload: { stage: 'lost', lostReason: '客户暂停采购' },
    });
    expect(lostOk.statusCode).toBe(200);
    expect((lostOk.json() as { ok: true; data: Customer }).data.lostReason).toBe('客户暂停采购');

    const deleteContactRes = await app.inject({
      method: 'DELETE',
      url: `/api/contacts/${secondContact.id}`,
      headers: { cookie },
    });
    expect(deleteContactRes.statusCode).toBe(200);
    expect((deleteContactRes.json() as { ok: true; data: ContactDeleteData }).data).toEqual({
      deleted: true,
    });

    const archiveCheckRes = await app.inject({
      method: 'GET',
      url: `/api/customers/${created.id}/archive-check`,
      headers: { cookie },
    });
    expect(archiveCheckRes.json()).toEqual({
      ok: true,
      data: { activeDealCount: 0, activeExpenseCount: 0 },
    });
    const archiveRes = await app.inject({
      method: 'POST',
      url: `/api/customers/${created.id}/archive`,
      headers: { cookie },
    });
    expect(archiveRes.statusCode).toBe(200);
    expect((archiveRes.json() as { ok: true; data: Customer }).data.archivedAt).not.toBeNull();

    const activeListRes = await app.inject({
      method: 'GET',
      url: '/api/customers',
      headers: { cookie },
    });
    expect((activeListRes.json() as { ok: true; data: CustomerListData }).data.total).toBe(0);
    const archivedListRes = await app.inject({
      method: 'GET',
      url: '/api/customers?archived=true',
      headers: { cookie },
    });
    const archivedList = (archivedListRes.json() as { ok: true; data: CustomerListData }).data;
    expect(archivedList.total).toBe(1);
    expect(archivedList.items[0]?.id).toBe(created.id);

    const restoreRes = await app.inject({
      method: 'POST',
      url: `/api/customers/${created.id}/restore`,
      headers: { cookie },
    });
    expect(restoreRes.statusCode).toBe(200);
    expect((restoreRes.json() as { ok: true; data: Customer }).data.archivedAt).toBeNull();
  });

  it('查询参数、路径参数与跨账号访问返回正确错误结构', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/customers',
      headers: { cookie },
      payload: { name: '隔离客户' },
    });
    const customer = (createRes.json() as { ok: true; data: Customer }).data;
    const contactRes = await app.inject({
      method: 'POST',
      url: `/api/customers/${customer.id}/contacts`,
      headers: { cookie },
      payload: { name: '隔离联系人', phone: '13800138000' },
    });
    const contact = (contactRes.json() as { ok: true; data: Contact }).data;

    for (const url of [
      '/api/customers?stage=bad',
      '/api/customers?page=abc',
      '/api/customers?page=0',
      '/api/customers?pageSize=101',
      '/api/customers?archived=maybe',
      '/api/customers?sortBy=totalDealAmount',
      '/api/customers/abc',
    ]) {
      const response = await app.inject({ method: 'GET', url, headers: { cookie } });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    }

    const otherListRes = await app.inject({
      method: 'GET',
      url: '/api/customers',
      headers: { cookie: otherCookie },
    });
    expect((otherListRes.json() as { ok: true; data: CustomerListData }).data).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });

    const forbiddenCases = [
      { method: 'GET' as const, url: `/api/customers/${customer.id}` },
      { method: 'PATCH' as const, url: `/api/customers/${customer.id}`, payload: { name: '越权' } },
      { method: 'POST' as const, url: `/api/customers/${customer.id}/archive`, payload: {} },
      { method: 'POST' as const, url: `/api/customers/${customer.id}/restore`, payload: {} },
      { method: 'GET' as const, url: `/api/customers/${customer.id}/contacts` },
      {
        method: 'POST' as const,
        url: `/api/customers/${customer.id}/contacts`,
        payload: { name: '越权联系人' },
      },
      { method: 'PATCH' as const, url: `/api/contacts/${contact.id}`, payload: { name: '越权' } },
      { method: 'DELETE' as const, url: `/api/contacts/${contact.id}` },
      {
        method: 'POST' as const,
        url: '/api/contacts/duplicate-check',
        payload: { customerId: customer.id, phone: '13800138000' },
      },
    ];
    for (const testCase of forbiddenCases) {
      const response = await app.inject({ ...testCase, headers: { cookie: otherCookie } });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({
        ok: false,
        error: { code: 'NOT_FOUND', message: expect.any(String) },
      });
    }
  });
});
