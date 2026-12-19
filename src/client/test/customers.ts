import type { Contact, Customer, Tag } from '../../shared/domain';
import type {
  CustomerDetailData,
  CustomerListData,
  CustomerListItem,
  CustomerMetrics,
} from '../../shared/api';

export const TEST_TAG: Tag = {
  id: 1,
  accountId: 1,
  name: '重点',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

export function makeCustomer(overrides: Partial<Customer> = {}): Customer {
  return {
    id: 1,
    accountId: 1,
    name: '星河科技',
    type: 'enterprise',
    stage: 'following',
    intention: 'high',
    source: 'referral',
    industry: '制造业',
    lostReason: null,
    remark: '重点客户',
    lastFollowUpAt: '2026-12-17T03:00:00.000Z',
    nextFollowUpDate: '2026-12-20',
    archivedAt: null,
    createdAt: '2026-12-01T02:00:00.000Z',
    updatedAt: '2026-12-17T03:00:00.000Z',
    ...overrides,
  };
}

export function makeContact(overrides: Partial<Contact> = {}): Contact {
  return {
    id: 11,
    accountId: 1,
    customerId: 1,
    name: '张三',
    phone: '13800138000',
    wechat: 'zswx',
    roleTitle: '采购负责人',
    isPrimary: true,
    remark: '关键对接人',
    createdAt: '2026-12-02T02:00:00.000Z',
    updatedAt: '2026-12-02T02:00:00.000Z',
    ...overrides,
  };
}

export const TEST_CONTACT: Contact = makeContact();

export function makeListItem(
  customer: Customer,
  tags: Tag[] = [],
  primaryContact: Contact | null = null,
): CustomerListItem {
  return { ...customer, tags, primaryContact };
}

export function makeListData(
  items: CustomerListItem[],
  total: number = items.length,
  page = 1,
  pageSize = 20,
): CustomerListData {
  return { items, total, page, pageSize };
}

export function makeDetailData(
  customer: Customer,
  tags: Tag[],
  contacts: Contact[],
  metrics: Partial<CustomerMetrics> = {},
): CustomerDetailData {
  return {
    customer,
    tags,
    contacts,
    metrics: {
      customerId: customer.id,
      customerName: customer.name,
      dealCount: 0,
      totalDealAmountCents: 0,
      totalPaidCents: 0,
      receivableCents: 0,
      overdueCents: 0,
      paymentStatus: null,
      associatedExpenseCents: 0,
      netContributionCents: 0,
      lastDealDate: null,
      lastPaymentDate: null,
      nextDueDate: null,
      ...metrics,
    },
  };
}

export function okBody<T>(data: T) {
  return { body: { ok: true as const, data } };
}
