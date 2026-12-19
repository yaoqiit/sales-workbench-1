import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppError } from '../../errors';
import { createAccount, getAccountById } from '../accounts';
import { createContact, deleteContact, getContact, listContacts, updateContact } from '../contacts';
import {
  archiveCustomer,
  createCustomer,
  getCustomer,
  getCustomerArchiveCheck,
  getCustomerTags,
  restoreCustomer,
  updateCustomer,
} from '../customers';
import { createDeal, voidDeal } from '../deals';
import { createExpense, restoreExpense, voidExpense } from '../expenses';
import { createFollowUp, deleteFollowUp, listFollowUps, updateFollowUp } from '../followUps';
import { createTag, deleteTag, listTags, renameTag, setCustomerTags } from '../tags';
import { captureAppError, closeTestEnv, createTestEnv, type TestEnv } from './helpers';

let env: TestEnv;

beforeEach(() => {
  env = createTestEnv();
});

afterEach(() => {
  closeTestEnv(env);
});

function expectError(fn: () => unknown, code: string): AppError {
  const error = captureAppError(fn);
  expect(error.code).toBe(code);
  return error;
}

describe('账号与客户规则', () => {
  it('账号创建校验用户名唯一与密码哈希非空', () => {
    const account = env.createAccount('tester2');
    expect(getAccountById(env, account).username).toBe('tester2');
    expectError(() => env.createAccount('tester2'), 'USERNAME_TAKEN');
    expectError(
      () => createAccount(env, { username: '   ', passwordHash: 'hash' }),
      'VALIDATION_ERROR',
    );
    expectError(
      () => createAccount(env, { username: 'tester3', passwordHash: '   ' }),
      'VALIDATION_ERROR',
    );
    expectError(() => getAccountById(env, 9999), 'NOT_FOUND');
  });

  it('CUS-R1/R3/R5：新建阶段限制、流失原因必填、阶段锁定与已成交由成交单驱动', () => {
    const customer = createCustomer(env, env.accountId, { name: '阶段测试' });
    expect(customer).toMatchObject({
      type: 'enterprise',
      stage: 'potential',
      intention: 'medium',
      source: 'other',
      lostReason: null,
      archivedAt: null,
    });
    const wonCreate = expectError(
      () => createCustomer(env, env.accountId, { name: '直建成交', stage: 'won' }),
      'VALIDATION_ERROR',
    );
    expect(wonCreate.message).toContain('不允许直接选择已成交');
    expectError(
      () => createCustomer(env, env.accountId, { name: '直建流失', stage: 'lost' }),
      'VALIDATION_ERROR',
    );

    const directWon = expectError(
      () => updateCustomer(env, env.accountId, customer.id, { stage: 'won' }),
      'VALIDATION_ERROR',
    );
    expect(directWon.message).toContain('不能直接修改为已成交');

    const lost = updateCustomer(env, env.accountId, customer.id, {
      stage: 'lost',
      lostReason: '价格原因',
    });
    expect(lost.stage).toBe('lost');
    expect(lost.lostReason).toBe('价格原因');
    expectError(
      () => updateCustomer(env, env.accountId, customer.id, { stage: 'lost', lostReason: '   ' }),
      'VALIDATION_ERROR',
    );
    const following = updateCustomer(env, env.accountId, customer.id, { stage: 'following' });
    expect(following.stage).toBe('following');
    expect(following.lostReason).toBeNull();

    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '阶段锁定成交',
      dealDate: '2026-12-10',
      amountCents: 10000,
    });
    expect(getCustomer(env, env.accountId, customer.id).stage).toBe('won');
    const locked = expectError(
      () => updateCustomer(env, env.accountId, customer.id, { stage: 'following' }),
      'CUSTOMER_STAGE_LOCKED',
    );
    expect(locked.message).toContain('阶段锁定为已成交');
    expect(updateCustomer(env, env.accountId, customer.id, { name: '阶段测试改名' }).name).toBe(
      '阶段测试改名',
    );

    voidDeal(env, env.accountId, deal.id, { fallbackStage: 'paused' });
    expect(getCustomer(env, env.accountId, customer.id).stage).toBe('paused');
  });

  it('CUS-R6：客户只能归档不能删除；有生效成交单或生效关联费用时不可归档，归档后可恢复', () => {
    const customer = createCustomer(env, env.accountId, { name: '归档测试' });
    const archived = archiveCustomer(env, env.accountId, customer.id);
    expect(archived.archivedAt).not.toBeNull();
    expectError(
      () => archiveCustomer(env, env.accountId, customer.id),
      'CUSTOMER_ALREADY_ARCHIVED',
    );
    const archivedEdit = expectError(
      () => updateCustomer(env, env.accountId, customer.id, { name: '改名' }),
      'CUSTOMER_ARCHIVED',
    );
    expect(archivedEdit.message).toContain('客户已归档');
    expectError(
      () =>
        createDeal(env, env.accountId, {
          customerId: customer.id,
          name: '归档单',
          dealDate: '2026-12-10',
          amountCents: 10000,
        }),
      'CUSTOMER_ARCHIVED',
    );
    const restored = restoreCustomer(env, env.accountId, customer.id);
    expect(restored.archivedAt).toBeNull();
    expectError(() => restoreCustomer(env, env.accountId, customer.id), 'CUSTOMER_NOT_ARCHIVED');

    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '归档前成交',
      dealDate: '2026-12-10',
      amountCents: 10000,
    });
    expect(getCustomerArchiveCheck(env, env.accountId, customer.id)).toEqual({
      activeDealCount: 1,
      activeExpenseCount: 0,
    });
    const blockedByDeal = expectError(
      () => archiveCustomer(env, env.accountId, customer.id),
      'CUSTOMER_HAS_ACTIVE_DEAL',
    );
    expect(blockedByDeal.message).toBe('客户存在生效成交单，不能归档');

    voidDeal(env, env.accountId, deal.id, { fallbackStage: 'following' });
    expect(getCustomerArchiveCheck(env, env.accountId, customer.id)).toEqual({
      activeDealCount: 0,
      activeExpenseCount: 0,
    });

    const expense = createExpense(env, env.accountId, {
      expenseDate: '2026-12-12',
      category: 'travel',
      amountCents: 2000,
      description: '差旅',
      customerId: customer.id,
    });
    expect(getCustomerArchiveCheck(env, env.accountId, customer.id)).toEqual({
      activeDealCount: 0,
      activeExpenseCount: 1,
    });
    const blockedByExpense = expectError(
      () => archiveCustomer(env, env.accountId, customer.id),
      'CUSTOMER_HAS_ACTIVE_EXPENSE',
    );
    expect(blockedByExpense.message).toBe('客户存在生效关联费用，不能归档');

    voidExpense(env, env.accountId, expense.id);
    archiveCustomer(env, env.accountId, customer.id);
    const restoreBlocked = expectError(
      () => restoreExpense(env, env.accountId, expense.id),
      'CUSTOMER_ARCHIVED',
    );
    expect(restoreBlocked.message).toContain('客户已归档');

    restoreCustomer(env, env.accountId, customer.id);
    expect(restoreExpense(env, env.accountId, expense.id).status).toBe('active');
  });

  it('客户标签：账号内唯一、覆盖设置、删除标签自动解除关联、跨账号隔离', () => {
    const tagKey = createTag(env, env.accountId, { name: '重点' });
    const tagVip = createTag(env, env.accountId, { name: '老客户' });
    expect(listTags(env, env.accountId).map((tag) => tag.name)).toEqual(['重点', '老客户']);
    expectError(() => createTag(env, env.accountId, { name: '重点' }), 'TAG_EXISTS');
    expectError(() => renameTag(env, env.accountId, tagVip.id, { name: '重点' }), 'TAG_EXISTS');
    expect(renameTag(env, env.accountId, tagVip.id, { name: 'VIP' }).name).toBe('VIP');

    const customer = createCustomer(env, env.accountId, {
      name: '标签客户',
      tagIds: [tagKey.id, tagVip.id],
    });
    expect(getCustomerTags(env, env.accountId, customer.id).map((tag) => tag.name)).toEqual([
      '重点',
      'VIP',
    ]);
    expect(
      setCustomerTags(env, env.accountId, customer.id, [tagVip.id, tagVip.id]).map(
        (tag) => tag.name,
      ),
    ).toEqual(['VIP']);
    expectError(() => setCustomerTags(env, env.accountId, customer.id, [9999]), 'NOT_FOUND');
    deleteTag(env, env.accountId, tagVip.id);
    expect(getCustomerTags(env, env.accountId, customer.id)).toEqual([]);

    const otherAccount = env.createAccount('other');
    const otherTag = createTag(env, otherAccount, { name: '重点' });
    expectError(() => getCustomerTags(env, otherAccount, customer.id), 'NOT_FOUND');
    expectError(() => setCustomerTags(env, otherAccount, customer.id, [otherTag.id]), 'NOT_FOUND');
    expectError(
      () => createCustomer(env, env.accountId, { name: '回滚客户', tagIds: [otherTag.id] }),
      'NOT_FOUND',
    );
    const rolledBack = env.db
      .prepare("SELECT COUNT(*) AS total FROM customers WHERE name = '回滚客户'")
      .get() as unknown as { total: number };
    expect(Number(rolledBack.total)).toBe(0);
  });

  it('数据隔离：其他账号无法访问或修改客户及其联系人、跟进、成交、费用', () => {
    const other = env.createAccount('other');
    const customer = createCustomer(env, env.accountId, { name: '隔离客户' });

    expectError(() => getCustomer(env, other, customer.id), 'NOT_FOUND');
    expectError(() => updateCustomer(env, other, customer.id, { name: 'x' }), 'NOT_FOUND');
    expectError(() => archiveCustomer(env, other, customer.id), 'NOT_FOUND');
    expectError(() => restoreCustomer(env, other, customer.id), 'NOT_FOUND');
    expectError(() => getCustomerArchiveCheck(env, other, customer.id), 'NOT_FOUND');
    expectError(() => createContact(env, other, customer.id, { name: '越权联系人' }), 'NOT_FOUND');
    expectError(
      () =>
        createFollowUp(env, other, customer.id, {
          followUpAt: '2026-12-18T01:00:00.000Z',
          method: 'phone',
          content: '越权跟进',
        }),
      'NOT_FOUND',
    );
    expectError(
      () =>
        createDeal(env, other, {
          customerId: customer.id,
          name: '越权成交',
          dealDate: '2026-12-10',
          amountCents: 100,
        }),
      'NOT_FOUND',
    );
    expectError(
      () =>
        createExpense(env, other, {
          expenseDate: '2026-12-10',
          category: 'other',
          amountCents: 100,
          description: '越权费用',
          customerId: customer.id,
        }),
      'NOT_FOUND',
    );
  });
});

describe('联系人与跟进记录', () => {
  it('联系人主要标记唯一、默认首个为主联系人、手机号格式校验', () => {
    const customer = createCustomer(env, env.accountId, { name: '联系人客户' });
    const first = createContact(env, env.accountId, customer.id, {
      name: '张三',
      phone: '13800138000',
      wechat: 'zhangsan',
      roleTitle: '采购负责人',
    });
    expect(first).toMatchObject({ isPrimary: true, phone: '13800138000' });

    const second = createContact(env, env.accountId, customer.id, { name: '李四' });
    expect(second.isPrimary).toBe(false);
    expect(second.phone).toBeNull();

    const secondPrimary = updateContact(env, env.accountId, second.id, { isPrimary: true });
    expect(secondPrimary.isPrimary).toBe(true);
    expect(getContact(env, env.accountId, first.id).isPrimary).toBe(false);

    const third = createContact(env, env.accountId, customer.id, {
      name: '王五',
      isPrimary: true,
    });
    const contacts = listContacts(env, env.accountId, customer.id);
    expect(contacts.filter((contact) => contact.isPrimary).map((contact) => contact.id)).toEqual([
      third.id,
    ]);
    expect(contacts).toHaveLength(3);

    const badPhone = expectError(
      () => createContact(env, env.accountId, customer.id, { name: '手机号错误', phone: '12345' }),
      'VALIDATION_ERROR',
    );
    expect(badPhone.message).toContain('手机号格式不正确');
    const badPhoneUpdate = expectError(
      () => updateContact(env, env.accountId, first.id, { phone: '23800138000' }),
      'VALIDATION_ERROR',
    );
    expect(badPhoneUpdate.message).toContain('手机号格式不正确');

    expect(updateContact(env, env.accountId, first.id, { phone: '' }).phone).toBeNull();
    deleteContact(env, env.accountId, first.id);
    expect(listContacts(env, env.accountId, customer.id)).toHaveLength(2);

    archiveCustomer(env, env.accountId, customer.id);
    expectError(
      () => createContact(env, env.accountId, customer.id, { name: '归档后联系人' }),
      'CUSTOMER_ARCHIVED',
    );
    expectError(
      () => updateContact(env, env.accountId, second.id, { name: '改名' }),
      'CUSTOMER_ARCHIVED',
    );
    expectError(() => deleteContact(env, env.accountId, second.id), 'CUSTOMER_ARCHIVED');
  });

  it('FUP-R1 ～ FUP-R3：最新跟进决定客户最后/下次跟进时间，补录与编辑删除后自动回退重算', () => {
    const customer = createCustomer(env, env.accountId, { name: '跟进客户' });
    const f1 = createFollowUp(env, env.accountId, customer.id, {
      followUpAt: '2026-12-10T02:00:00.000Z',
      method: 'phone',
      content: '首次沟通',
      feedback: '意向提升',
      nextFollowUpDate: '2026-12-15',
    });
    expect(f1.followUpAt).toBe('2026-12-10T02:00:00.000Z');
    let current = getCustomer(env, env.accountId, customer.id);
    expect(current.lastFollowUpAt).toBe('2026-12-10T02:00:00.000Z');
    expect(current.nextFollowUpDate).toBe('2026-12-15');

    const f2 = createFollowUp(env, env.accountId, customer.id, {
      followUpAt: '2026-12-05T02:00:00.000Z',
      method: 'wechat',
      content: '补录较早沟通',
      nextFollowUpDate: '2026-12-20',
    });
    current = getCustomer(env, env.accountId, customer.id);
    expect(current.lastFollowUpAt).toBe('2026-12-10T02:00:00.000Z');
    expect(current.nextFollowUpDate).toBe('2026-12-15');
    expect(listFollowUps(env, env.accountId, customer.id).map((item) => item.id)).toEqual([
      f1.id,
      f2.id,
    ]);

    env.setNow('2026-12-18T05:00:00.000Z');
    const f3 = createFollowUp(env, env.accountId, customer.id, {
      followUpAt: '2026-12-10T02:00:00.000Z',
      method: 'meeting',
      content: '同日跟进补录（创建更晚）',
      nextFollowUpDate: '2026-12-25',
    });
    current = getCustomer(env, env.accountId, customer.id);
    expect(current.lastFollowUpAt).toBe('2026-12-10T02:00:00.000Z');
    expect(current.nextFollowUpDate).toBe('2026-12-25');

    const f4 = createFollowUp(env, env.accountId, customer.id, {
      followUpAt: '2026-12-18T01:00:00.000Z',
      method: 'phone',
      content: '今日回访，不设下次时间',
    });
    expect(f4.nextFollowUpDate).toBeNull();
    current = getCustomer(env, env.accountId, customer.id);
    expect(current.lastFollowUpAt).toBe('2026-12-18T01:00:00.000Z');
    expect(current.nextFollowUpDate).toBeNull();

    updateFollowUp(env, env.accountId, f4.id, { nextFollowUpDate: '2026-12-22' });
    expect(getCustomer(env, env.accountId, customer.id).nextFollowUpDate).toBe('2026-12-22');

    deleteFollowUp(env, env.accountId, f4.id);
    current = getCustomer(env, env.accountId, customer.id);
    expect(current.lastFollowUpAt).toBe('2026-12-10T02:00:00.000Z');
    expect(current.nextFollowUpDate).toBe('2026-12-25');

    deleteFollowUp(env, env.accountId, f3.id);
    current = getCustomer(env, env.accountId, customer.id);
    expect(current.nextFollowUpDate).toBe('2026-12-15');

    deleteFollowUp(env, env.accountId, f1.id);
    current = getCustomer(env, env.accountId, customer.id);
    expect(current.lastFollowUpAt).toBe('2026-12-05T02:00:00.000Z');
    expect(current.nextFollowUpDate).toBe('2026-12-20');

    deleteFollowUp(env, env.accountId, f2.id);
    current = getCustomer(env, env.accountId, customer.id);
    expect(current.lastFollowUpAt).toBeNull();
    expect(current.nextFollowUpDate).toBeNull();
  });

  it('跟进时间不得晚于当前时间，下次跟进不得早于跟进日期，关联成交单须同客户且生效', () => {
    const customer = createCustomer(env, env.accountId, { name: '跟进校验客户' });
    const future = expectError(
      () =>
        createFollowUp(env, env.accountId, customer.id, {
          followUpAt: '2026-12-19T00:00:00.000Z',
          method: 'phone',
          content: '未来跟进',
        }),
      'VALIDATION_ERROR',
    );
    expect(future.message).toContain('不得晚于当前时间');
    expectError(
      () =>
        createFollowUp(env, env.accountId, customer.id, {
          followUpAt: '2026-12-18T01:00:00.000Z',
          method: 'phone',
          content: '下次时间早于跟进日期',
          nextFollowUpDate: '2026-12-17',
        }),
      'VALIDATION_ERROR',
    );
    const noZone = expectError(
      () =>
        createFollowUp(env, env.accountId, customer.id, {
          followUpAt: '2026-12-18 10:00:00',
          method: 'phone',
          content: '无时区时间',
        }),
      'VALIDATION_ERROR',
    );
    expect(noZone.message).toContain('ISO 8601');

    const sameDay = createFollowUp(env, env.accountId, customer.id, {
      followUpAt: '2026-12-18T01:00:00.000Z',
      method: 'other',
      content: '同日下次跟进允许',
      nextFollowUpDate: '2026-12-18',
    });
    expect(sameDay.nextFollowUpDate).toBe('2026-12-18');

    const otherCustomer = createCustomer(env, env.accountId, { name: '其他客户' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '客户成交单',
      dealDate: '2026-12-10',
      amountCents: 10000,
    });
    const mismatch = expectError(
      () =>
        createFollowUp(env, env.accountId, otherCustomer.id, {
          followUpAt: '2026-12-18T01:00:00.000Z',
          method: 'phone',
          content: '错配成交单',
          dealId: deal.id,
        }),
      'VALIDATION_ERROR',
    );
    expect(mismatch.message).toContain('必须属于当前客户');

    const linked = createFollowUp(env, env.accountId, customer.id, {
      followUpAt: '2026-12-18T01:00:00.000Z',
      method: 'phone',
      content: '售后跟进',
      dealId: deal.id,
    });
    expect(linked.dealId).toBe(deal.id);

    voidDeal(env, env.accountId, deal.id, { fallbackStage: 'following' });
    const voidedDeal = expectError(
      () =>
        createFollowUp(env, env.accountId, customer.id, {
          followUpAt: '2026-12-18T01:00:00.000Z',
          method: 'phone',
          content: '关联作废成交单',
          dealId: deal.id,
        }),
      'VALIDATION_ERROR',
    );
    expect(voidedDeal.message).toContain('生效成交单');

    archiveCustomer(env, env.accountId, customer.id);
    expectError(
      () =>
        createFollowUp(env, env.accountId, customer.id, {
          followUpAt: '2026-12-18T01:00:00.000Z',
          method: 'phone',
          content: '归档后跟进',
        }),
      'CUSTOMER_ARCHIVED',
    );
    expectError(
      () => updateFollowUp(env, env.accountId, sameDay.id, { content: '改' }),
      'CUSTOMER_ARCHIVED',
    );
    expectError(() => deleteFollowUp(env, env.accountId, sameDay.id), 'CUSTOMER_ARCHIVED');
  });
});
