import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CustomerStage } from '../../../shared/domain';
import type { AppError } from '../../errors';
import {
  checkContactPhoneDuplicates,
  createContact,
  listContacts,
  updateContact,
} from '../contacts';
import {
  archiveCustomer,
  checkCustomerDuplicates,
  createCustomer,
  getCustomerDetail,
  listCustomers,
  restoreCustomer,
  updateCustomer,
} from '../customers';
import { createFollowUp } from '../followUps';
import { createTag } from '../tags';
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

function namesOf(items: Array<{ name: string }>): string[] {
  return items.map((item) => item.name);
}

describe('客户列表查询', () => {
  it('关键词搜索覆盖客户名称与联系人姓名、手机号、微信号，归档客户默认不出现', () => {
    const tag = createTag(env, env.accountId, { name: '重点' });
    const alpha = createCustomer(env, env.accountId, { name: '星河科技', tagIds: [tag.id] });
    createContact(env, env.accountId, alpha.id, {
      name: '张三',
      phone: '13800138000',
      wechat: 'zswx',
    });
    const beta = createCustomer(env, env.accountId, { name: '明月商贸' });
    createContact(env, env.accountId, beta.id, {
      name: '李四',
      phone: '13900139000',
      wechat: 'lisiwx',
    });
    const archived = createCustomer(env, env.accountId, { name: '星河旧客户' });
    archiveCustomer(env, env.accountId, archived.id);
    createCustomer(env, env.accountId, { name: '100%_测试' });

    const otherAccount = env.createAccount('other');
    const otherCustomer = createCustomer(env, otherAccount, { name: '星河科技' });
    createContact(env, otherAccount, otherCustomer.id, {
      name: '张三',
      phone: '13800138000',
      wechat: 'zswx',
    });

    expect(namesOf(listCustomers(env, env.accountId, { keyword: '星河' }).items)).toEqual([
      '星河科技',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { keyword: '张三' }).items)).toEqual([
      '星河科技',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { keyword: '13800138' }).items)).toEqual([
      '星河科技',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { keyword: 'zswx' }).items)).toEqual([
      '星河科技',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { keyword: '李四' }).items)).toEqual([
      '明月商贸',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { keyword: 'lisiwx' }).items)).toEqual([
      '明月商贸',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { keyword: '不存在' }).items)).toEqual([]);
    expect(namesOf(listCustomers(env, env.accountId, { keyword: '100%' }).items)).toEqual([
      '100%_测试',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { keyword: '_' }).items)).toEqual([
      '100%_测试',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { keyword: '%' }).items)).toEqual([
      '100%_测试',
    ]);

    const archivedResult = listCustomers(env, env.accountId, { keyword: '星河', archived: true });
    expect(namesOf(archivedResult.items)).toEqual(['星河旧客户']);
    expect(archivedResult.total).toBe(1);

    const activeItem = listCustomers(env, env.accountId, { keyword: '星河' }).items[0];
    expect(activeItem?.tags.map((item) => item.name)).toEqual(['重点']);
    expect(activeItem?.primaryContact?.name).toBe('张三');

    restoreCustomer(env, env.accountId, archived.id);
    expect(listCustomers(env, env.accountId, { keyword: '星河' }).total).toBe(2);
    expect(listCustomers(env, env.accountId, { archived: true }).total).toBe(0);
  });

  it('按阶段、意向等级、来源、标签筛选并支持组合筛选', () => {
    const tagKey = createTag(env, env.accountId, { name: '重点' });
    const tagOld = createTag(env, env.accountId, { name: '老客户' });
    const c1 = createCustomer(env, env.accountId, {
      name: '客户一',
      stage: 'potential',
      intention: 'high',
      source: 'referral',
      tagIds: [tagKey.id],
    });
    const c2 = createCustomer(env, env.accountId, {
      name: '客户二',
      stage: 'following',
      intention: 'medium',
      source: 'online',
      tagIds: [tagKey.id, tagOld.id],
    });
    createCustomer(env, env.accountId, {
      name: '客户三',
      stage: 'paused',
      intention: 'low',
      source: 'exhibition',
      tagIds: [tagOld.id],
    });
    const c4 = createCustomer(env, env.accountId, {
      name: '客户四',
      source: 'cold_call',
    });
    updateCustomer(env, env.accountId, c4.id, { stage: 'lost', lostReason: '预算不足' });

    expect(namesOf(listCustomers(env, env.accountId, { stage: 'following' }).items)).toEqual([
      '客户二',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { stage: 'lost' }).items)).toEqual(['客户四']);
    expect(namesOf(listCustomers(env, env.accountId, { intention: 'high' }).items)).toEqual([
      '客户一',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { source: 'exhibition' }).items)).toEqual([
      '客户三',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { tagId: tagKey.id }).items).sort()).toEqual([
      '客户一',
      '客户二',
    ]);
    expect(namesOf(listCustomers(env, env.accountId, { tagId: tagOld.id }).items).sort()).toEqual(
      ['客户二', '客户三'].sort(),
    );
    expect(
      listCustomers(env, env.accountId, { stage: 'following', tagId: tagOld.id }).items.map(
        (item) => item.name,
      ),
    ).toEqual(['客户二']);
    expect(listCustomers(env, env.accountId, { tagId: 9999 }).items).toEqual([]);

    const otherAccount = env.createAccount('other');
    const otherTag = createTag(env, otherAccount, { name: '重点' });
    expect(listCustomers(env, env.accountId, { tagId: otherTag.id }).items).toEqual([]);
    expect(namesOf(listCustomers(env, otherAccount, { tagId: otherTag.id }).items)).toEqual([]);

    archiveCustomer(env, env.accountId, c1.id);
    expect(namesOf(listCustomers(env, env.accountId, { tagId: tagKey.id }).items)).toEqual([
      '客户二',
    ]);
    expect(
      namesOf(listCustomers(env, env.accountId, { tagId: tagKey.id, archived: true }).items),
    ).toEqual(['客户一']);
    expect(c2.stage).toBe('following');
  });

  it('排序：默认最近更新倒序，支持最近跟进、下次跟进、创建时间排序且空值靠后', () => {
    env.setNow('2026-12-18T01:00:00.000Z');
    const a = createCustomer(env, env.accountId, { name: '客户A' });
    env.setNow('2026-12-18T01:05:00.000Z');
    const b = createCustomer(env, env.accountId, { name: '客户B' });
    env.setNow('2026-12-18T01:10:00.000Z');
    const c = createCustomer(env, env.accountId, { name: '客户C' });

    env.setNow('2026-12-18T02:00:00.000Z');
    createFollowUp(env, env.accountId, b.id, {
      followUpAt: '2026-12-10T02:00:00.000Z',
      method: 'phone',
      content: 'B 跟进',
      nextFollowUpDate: '2026-12-20',
    });
    env.setNow('2026-12-18T02:02:00.000Z');
    createFollowUp(env, env.accountId, c.id, {
      followUpAt: '2026-12-12T02:00:00.000Z',
      method: 'wechat',
      content: 'C 跟进',
      nextFollowUpDate: '2026-12-19',
    });
    env.setNow('2026-12-18T02:05:00.000Z');
    updateCustomer(env, env.accountId, a.id, { name: '客户A改' });

    expect(namesOf(listCustomers(env, env.accountId).items)).toEqual(['客户A改', '客户C', '客户B']);
    expect(
      namesOf(listCustomers(env, env.accountId, { sortBy: 'updatedAt', sortOrder: 'asc' }).items),
    ).toEqual(['客户B', '客户C', '客户A改']);

    expect(namesOf(listCustomers(env, env.accountId, { sortBy: 'lastFollowUpAt' }).items)).toEqual([
      '客户C',
      '客户B',
      '客户A改',
    ]);
    expect(
      namesOf(
        listCustomers(env, env.accountId, { sortBy: 'lastFollowUpAt', sortOrder: 'asc' }).items,
      ),
    ).toEqual(['客户B', '客户C', '客户A改']);

    expect(
      namesOf(listCustomers(env, env.accountId, { sortBy: 'nextFollowUpDate' }).items),
    ).toEqual(['客户C', '客户B', '客户A改']);
    expect(
      namesOf(
        listCustomers(env, env.accountId, { sortBy: 'nextFollowUpDate', sortOrder: 'desc' }).items,
      ),
    ).toEqual(['客户B', '客户C', '客户A改']);

    expect(namesOf(listCustomers(env, env.accountId, { sortBy: 'createdAt' }).items)).toEqual([
      '客户C',
      '客户B',
      '客户A改',
    ]);
    expect(
      namesOf(listCustomers(env, env.accountId, { sortBy: 'createdAt', sortOrder: 'asc' }).items),
    ).toEqual(['客户A改', '客户B', '客户C']);

    const pageOne = listCustomers(env, env.accountId, { page: 1, pageSize: 2 });
    expect(pageOne.total).toBe(3);
    expect(pageOne.page).toBe(1);
    expect(pageOne.pageSize).toBe(2);
    expect(namesOf(pageOne.items)).toEqual(['客户A改', '客户C']);
    const pageTwo = listCustomers(env, env.accountId, { page: 2, pageSize: 2 });
    expect(namesOf(pageTwo.items)).toEqual(['客户B']);
    const pageThree = listCustomers(env, env.accountId, { page: 3, pageSize: 2 });
    expect(pageThree.items).toEqual([]);
    expect(pageThree.total).toBe(3);
    expect(listCustomers(env, env.accountId).pageSize).toBe(20);
  });

  it('非法筛选、排序与分页参数返回校验错误，账号间数据隔离', () => {
    createCustomer(env, env.accountId, { name: '当前账号客户' });
    const otherAccount = env.createAccount('other');
    createCustomer(env, otherAccount, { name: '其他账号客户' });

    expect(namesOf(listCustomers(env, otherAccount).items)).toEqual(['其他账号客户']);
    expectError(
      () => listCustomers(env, env.accountId, { stage: 'bad' as CustomerStage }),
      'VALIDATION_ERROR',
    );
    expectError(
      () => listCustomers(env, env.accountId, { intention: 'bad' as never }),
      'VALIDATION_ERROR',
    );
    expectError(
      () => listCustomers(env, env.accountId, { source: 'bad' as never }),
      'VALIDATION_ERROR',
    );
    expectError(() => listCustomers(env, env.accountId, { tagId: 0 }), 'VALIDATION_ERROR');
    expectError(() => listCustomers(env, env.accountId, { page: 0 }), 'VALIDATION_ERROR');
    expectError(() => listCustomers(env, env.accountId, { pageSize: 101 }), 'VALIDATION_ERROR');
    expectError(
      () => listCustomers(env, env.accountId, { sortBy: 'totalDealAmount' as never }),
      'VALIDATION_ERROR',
    );
    expectError(
      () => listCustomers(env, env.accountId, { sortOrder: 'bad' as never }),
      'VALIDATION_ERROR',
    );
    expectError(
      () => listCustomers(env, env.accountId, { archived: 'yes' as never }),
      'VALIDATION_ERROR',
    );
  });

  it('客户字段与长度校验：必填、类型、枚举与长度上限', () => {
    expectError(() => createCustomer(env, env.accountId, { name: '   ' }), 'VALIDATION_ERROR');
    expectError(
      () => createCustomer(env, env.accountId, { name: '客'.repeat(101) }),
      'VALIDATION_ERROR',
    );
    expectError(
      () => createCustomer(env, env.accountId, { name: '长度客户', remark: '备'.repeat(1001) }),
      'VALIDATION_ERROR',
    );
    expectError(
      () => createCustomer(env, env.accountId, { name: '类型客户', type: 'bad' as never }),
      'VALIDATION_ERROR',
    );
    expectError(
      () => createCustomer(env, env.accountId, { name: '意向客户', intention: 'bad' as never }),
      'VALIDATION_ERROR',
    );
    expectError(
      () => createCustomer(env, env.accountId, { name: '来源客户', source: 'bad' as never }),
      'VALIDATION_ERROR',
    );

    const customer = createCustomer(env, env.accountId, {
      name: '字段校验客户',
      industry: '制造业',
      remark: '备注内容',
    });
    expect(customer.industry).toBe('制造业');
    expect(customer.remark).toBe('备注内容');

    expectError(
      () => createContact(env, env.accountId, customer.id, { name: '   ' }),
      'VALIDATION_ERROR',
    );
    expectError(
      () => createContact(env, env.accountId, customer.id, { name: '名'.repeat(51) }),
      'VALIDATION_ERROR',
    );
    expectError(
      () =>
        createContact(env, env.accountId, customer.id, {
          name: '备注超长',
          remark: '备'.repeat(501),
        }),
      'VALIDATION_ERROR',
    );
    const contact = createContact(env, env.accountId, customer.id, {
      name: '正常联系人',
      wechat: 'wx_ok',
      roleTitle: '采购',
      remark: '联系人备注',
    });
    expect(contact).toMatchObject({
      wechat: 'wx_ok',
      roleTitle: '采购',
      remark: '联系人备注',
    });
  });
});

describe('客户与联系人重复提示', () => {
  it('客户详情聚合基础信息、标签与联系人；重复检查提示同名客户与相同联系人手机号', () => {
    const tag = createTag(env, env.accountId, { name: '重点' });
    const first = createCustomer(env, env.accountId, { name: '张三公司', tagIds: [tag.id] });
    const firstContact = createContact(env, env.accountId, first.id, {
      name: '张三',
      phone: '13800138000',
    });
    const second = createCustomer(env, env.accountId, { name: '张三公司' });
    const secondContact = createContact(env, env.accountId, second.id, {
      name: '张三三',
      phone: '13800138000',
    });

    const detail = getCustomerDetail(env, env.accountId, first.id);
    expect(detail.customer.name).toBe('张三公司');
    expect(detail.tags.map((item) => item.name)).toEqual(['重点']);
    expect(detail.contacts.map((item) => item.name)).toEqual(['张三']);

    const byName = checkCustomerDuplicates(env, env.accountId, { name: '  张三公司  ' });
    expect(byName.possibleDuplicate).toBe(true);
    expect(byName.nameMatches.map((item) => item.id).sort()).toEqual([first.id, second.id].sort());
    expect(byName.phoneMatches).toEqual([]);

    const excludedName = checkCustomerDuplicates(env, env.accountId, {
      name: '张三公司',
      excludeCustomerId: first.id,
    });
    expect(excludedName.nameMatches.map((item) => item.id)).toEqual([second.id]);

    const byPhone = checkCustomerDuplicates(env, env.accountId, {
      name: '全新客户',
      phone: '13800138000',
    });
    expect(byPhone.possibleDuplicate).toBe(true);
    expect(byPhone.nameMatches).toEqual([]);
    expect(byPhone.phoneMatches.map((item) => item.contactId).sort()).toEqual(
      [firstContact.id, secondContact.id].sort(),
    );
    expect(byPhone.phoneMatches[0]?.customerName).toBeTruthy();

    const excludedPhone = checkCustomerDuplicates(env, env.accountId, {
      phone: '13800138000',
      excludeCustomerId: first.id,
    });
    expect(excludedPhone.phoneMatches.map((item) => item.contactId)).toEqual([secondContact.id]);

    const clean = checkCustomerDuplicates(env, env.accountId, {
      name: '完全没有的客户',
      phone: '13900139000',
    });
    expect(clean).toEqual({
      possibleDuplicate: false,
      nameMatches: [],
      phoneMatches: [],
    });
    expectError(
      () => checkCustomerDuplicates(env, env.accountId, { phone: '12345' }),
      'VALIDATION_ERROR',
    );

    const otherAccount = env.createAccount('other');
    const otherCustomer = createCustomer(env, otherAccount, { name: '张三公司' });
    createContact(env, otherAccount, otherCustomer.id, { name: '张三', phone: '13800138000' });
    const currentCheck = checkCustomerDuplicates(env, env.accountId, {
      name: '张三公司',
      phone: '13800138000',
    });
    expect(currentCheck.nameMatches.map((item) => item.id).sort()).toEqual(
      [first.id, second.id].sort(),
    );
    expect(currentCheck.phoneMatches.map((item) => item.contactId).sort()).toEqual(
      [firstContact.id, secondContact.id].sort(),
    );

    archiveCustomer(env, env.accountId, second.id);
    const afterArchive = checkCustomerDuplicates(env, env.accountId, {
      name: '张三公司',
      phone: '13800138000',
    });
    expect(afterArchive.nameMatches.map((item) => item.id)).toEqual([first.id]);
    expect(afterArchive.phoneMatches.map((item) => item.contactId)).toEqual([firstContact.id]);
    restoreCustomer(env, env.accountId, second.id);
    expect(
      checkCustomerDuplicates(env, env.accountId, { name: '张三公司' }).nameMatches,
    ).toHaveLength(2);
  });

  it('联系人手机号重复检查区分同客户与其他客户，且不阻止保存', () => {
    const customerOne = createCustomer(env, env.accountId, { name: '客户一' });
    const customerTwo = createCustomer(env, env.accountId, { name: '客户二' });
    const first = createContact(env, env.accountId, customerOne.id, {
      name: '甲',
      phone: '13800138000',
    });
    const duplicateSame = createContact(env, env.accountId, customerOne.id, {
      name: '乙',
      phone: '13800138000',
    });
    expect(duplicateSame.phone).toBe('13800138000');
    const other = createContact(env, env.accountId, customerTwo.id, {
      name: '丙',
      phone: '13800138000',
    });
    expect(listContacts(env, env.accountId, customerOne.id)).toHaveLength(2);

    const check = checkContactPhoneDuplicates(env, env.accountId, {
      customerId: customerOne.id,
      phone: '13800138000',
    });
    expect(check.possibleDuplicate).toBe(true);
    expect(check.sameCustomerMatches.map((item) => item.contactId).sort()).toEqual(
      [first.id, duplicateSame.id].sort(),
    );
    expect(check.otherCustomerMatches.map((item) => item.contactId)).toEqual([other.id]);
    expect(check.otherCustomerMatches[0]?.customerName).toBe('客户二');

    const excluded = checkContactPhoneDuplicates(env, env.accountId, {
      customerId: customerOne.id,
      phone: '13800138000',
      excludeContactId: duplicateSame.id,
    });
    expect(excluded.sameCustomerMatches.map((item) => item.contactId)).toEqual([first.id]);

    const editFirst = checkContactPhoneDuplicates(env, env.accountId, {
      customerId: customerOne.id,
      phone: '13800138000',
      excludeContactId: first.id,
    });
    expect(editFirst.sameCustomerMatches.map((item) => item.contactId)).toEqual([duplicateSame.id]);

    expect(
      checkContactPhoneDuplicates(env, env.accountId, {
        customerId: customerOne.id,
        phone: '13900139000',
      }),
    ).toEqual({ possibleDuplicate: false, sameCustomerMatches: [], otherCustomerMatches: [] });
    expect(
      checkContactPhoneDuplicates(env, env.accountId, {
        customerId: customerOne.id,
        phone: '',
      }).possibleDuplicate,
    ).toBe(false);
    expectError(
      () =>
        checkContactPhoneDuplicates(env, env.accountId, {
          customerId: customerOne.id,
          phone: '12345',
        }),
      'VALIDATION_ERROR',
    );

    const otherAccount = env.createAccount('other');
    expectError(
      () =>
        checkContactPhoneDuplicates(env, otherAccount, {
          customerId: customerOne.id,
          phone: '13800138000',
        }),
      'NOT_FOUND',
    );
    const otherCustomer = createCustomer(env, otherAccount, { name: '其他客户' });
    createContact(env, otherAccount, otherCustomer.id, { name: '丁', phone: '13700137000' });
    expect(
      checkContactPhoneDuplicates(env, env.accountId, {
        customerId: customerOne.id,
        phone: '13700137000',
      }).possibleDuplicate,
    ).toBe(false);

    archiveCustomer(env, env.accountId, customerTwo.id);
    const afterArchive = checkContactPhoneDuplicates(env, env.accountId, {
      customerId: customerOne.id,
      phone: '13800138000',
    });
    expect(afterArchive.otherCustomerMatches).toEqual([]);
    expect(afterArchive.sameCustomerMatches).toHaveLength(2);
    restoreCustomer(env, env.accountId, customerTwo.id);

    const updated = updateContact(env, env.accountId, duplicateSame.id, {
      phone: '13900139000',
      isPrimary: true,
    });
    expect(updated.phone).toBe('13900139000');
    expect(
      listContacts(env, env.accountId, customerOne.id).filter((item) => item.isPrimary),
    ).toHaveLength(1);
  });
});
