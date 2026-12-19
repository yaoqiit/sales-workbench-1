import type {
  CustomerIntention,
  CustomerSource,
  CustomerStage,
  CustomerType,
  DealStatus,
  ExpenseCategory,
  ExpensePayer,
  ExpenseStatus,
  FollowUpMethod,
  MaterialCategory,
  PaymentMethod,
  PaymentRecordStatus,
  PaymentStatus,
  ReimbursementStatus,
} from './domain';
import {
  CUSTOMER_INTENTIONS,
  CUSTOMER_SOURCES,
  CUSTOMER_TYPES,
  EXPENSE_CATEGORIES,
  EXPENSE_PAYERS,
  EXPENSE_STATUSES,
  FOLLOW_UP_METHODS,
  MATERIAL_CATEGORIES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  REIMBURSEMENT_STATUSES,
} from './domain';

export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  enterprise: '企业',
  individual: '个人',
};

export const CUSTOMER_STAGE_TAG_COLORS: Record<CustomerStage, string> = {
  potential: 'default',
  following: 'processing',
  won: 'success',
  paused: 'warning',
  lost: 'error',
};

export const CUSTOMER_STAGE_LABELS: Record<CustomerStage, string> = {
  potential: '潜在',
  following: '跟进中',
  won: '已成交',
  paused: '暂停',
  lost: '流失',
};

export const CUSTOMER_INTENTION_LABELS: Record<CustomerIntention, string> = {
  high: '高',
  medium: '中',
  low: '低',
};

export const CUSTOMER_SOURCE_LABELS: Record<CustomerSource, string> = {
  referral: '转介绍',
  online: '线上咨询',
  exhibition: '展会',
  cold_call: '电话开发',
  cold_visit: '陌生拜访',
  other: '其他',
};

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

export const CUSTOMER_TYPE_OPTIONS: readonly SelectOption<CustomerType>[] = CUSTOMER_TYPES.map(
  (value) => ({ value, label: CUSTOMER_TYPE_LABELS[value] }),
);

/** 当前阶段入口：潜在 / 跟进中 / 暂停 / 流失（暂不提供“已成交”入口） */
export const CUSTOMER_STAGE_OPTIONS: readonly SelectOption<CustomerStage>[] = [
  { value: 'potential', label: CUSTOMER_STAGE_LABELS.potential },
  { value: 'following', label: CUSTOMER_STAGE_LABELS.following },
  { value: 'paused', label: CUSTOMER_STAGE_LABELS.paused },
  { value: 'lost', label: CUSTOMER_STAGE_LABELS.lost },
];

/** 新建客户时可选阶段：潜在 / 跟进中 / 暂停（“已成交”由成交单驱动，“流失”在编辑时选择） */
export const CUSTOMER_CREATE_STAGE_OPTIONS: readonly SelectOption<CustomerStage>[] =
  CUSTOMER_STAGE_OPTIONS.filter((option) => option.value !== 'lost');

export const CUSTOMER_INTENTION_OPTIONS: readonly SelectOption<CustomerIntention>[] =
  CUSTOMER_INTENTIONS.map((value) => ({ value, label: CUSTOMER_INTENTION_LABELS[value] }));

export const CUSTOMER_SOURCE_OPTIONS: readonly SelectOption<CustomerSource>[] =
  CUSTOMER_SOURCES.map((value) => ({ value, label: CUSTOMER_SOURCE_LABELS[value] }));

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: '银行转账',
  wechat: '微信',
  alipay: '支付宝',
  cash: '现金',
  acceptance_bill: '承兑汇票',
  other: '其他',
};

export const PAYMENT_METHOD_OPTIONS: readonly SelectOption<PaymentMethod>[] = PAYMENT_METHODS.map(
  (value) => ({ value, label: PAYMENT_METHOD_LABELS[value] }),
);

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: '未回款',
  partial: '部分回款',
  settled: '已结清',
  overdue: '有逾期',
};

export const PAYMENT_STATUS_OPTIONS: readonly SelectOption<PaymentStatus>[] = PAYMENT_STATUSES.map(
  (value) => ({ value, label: PAYMENT_STATUS_LABELS[value] }),
);

export const PAYMENT_STATUS_TAG_COLORS: Record<PaymentStatus, string> = {
  unpaid: 'default',
  partial: 'processing',
  settled: 'success',
  overdue: 'error',
};

export const PLAN_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: '未收',
  partial: '部分回款',
  settled: '已结清',
  overdue: '已逾期',
};

export const PAYMENT_RECORD_STATUS_LABELS: Record<PaymentRecordStatus, string> = {
  active: '生效',
  voided: '已作废',
};

export const PAYMENT_RECORD_STATUS_OPTIONS: readonly SelectOption<PaymentRecordStatus>[] = [
  { value: 'active', label: PAYMENT_RECORD_STATUS_LABELS.active },
  { value: 'voided', label: PAYMENT_RECORD_STATUS_LABELS.voided },
];

export const PAYMENT_RECORD_STATUS_TAG_COLORS: Record<PaymentRecordStatus, string> = {
  active: 'success',
  voided: 'default',
};

export const DEAL_STATUS_LABELS: Record<DealStatus, string> = {
  active: '生效',
  voided: '已作废',
};

export const DEAL_STATUS_OPTIONS: readonly SelectOption<DealStatus>[] = [
  { value: 'active', label: DEAL_STATUS_LABELS.active },
  { value: 'voided', label: DEAL_STATUS_LABELS.voided },
];

export const DEAL_STATUS_TAG_COLORS: Record<DealStatus, string> = {
  active: 'blue',
  voided: 'default',
};

export const DEAL_CUSTOMER_SORT_OPTIONS = [
  { value: 'receivableCents:desc', label: '待收金额（高→低）' },
  { value: 'totalDealAmountCents:desc', label: '累计成交金额（高→低）' },
  { value: 'totalPaidCents:desc', label: '累计回款（高→低）' },
  { value: 'lastDealDate:desc', label: '最近成交日期（新→旧）' },
] as const;

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  business_entertainment: '业务招待',
  travel: '差旅交通',
  gift: '礼品',
  sample: '样品',
  promotion: '推广',
  office_communication: '办公通讯',
  other: '其他',
};

export const EXPENSE_CATEGORY_OPTIONS: readonly SelectOption<ExpenseCategory>[] =
  EXPENSE_CATEGORIES.map((value) => ({ value, label: EXPENSE_CATEGORY_LABELS[value] }));

export const FOLLOW_UP_METHOD_LABELS: Record<FollowUpMethod, string> = {
  phone: '电话',
  wechat: '微信',
  meeting: '面谈',
  email: '邮件',
  other: '其他',
};

export const FOLLOW_UP_METHOD_TAG_COLORS: Record<FollowUpMethod, string> = {
  phone: 'blue',
  wechat: 'green',
  meeting: 'purple',
  email: 'cyan',
  other: 'default',
};

export const FOLLOW_UP_METHOD_OPTIONS: readonly SelectOption<FollowUpMethod>[] =
  FOLLOW_UP_METHODS.map((value) => ({ value, label: FOLLOW_UP_METHOD_LABELS[value] }));

export const EXPENSE_PAYER_LABELS: Record<ExpensePayer, string> = {
  personal_advance: '个人垫付',
  personal_self: '个人自费',
  company_direct: '公司直付',
};

export const EXPENSE_PAYER_OPTIONS: readonly SelectOption<ExpensePayer>[] = EXPENSE_PAYERS.map(
  (value) => ({ value, label: EXPENSE_PAYER_LABELS[value] }),
);

export const REIMBURSEMENT_STATUS_LABELS: Record<ReimbursementStatus, string> = {
  pending: '待报销',
  reimbursed: '已报销',
  not_required: '无需报销',
};

export const REIMBURSEMENT_STATUS_OPTIONS: readonly SelectOption<ReimbursementStatus>[] =
  REIMBURSEMENT_STATUSES.map((value) => ({ value, label: REIMBURSEMENT_STATUS_LABELS[value] }));

export const REIMBURSEMENT_STATUS_TAG_COLORS: Record<ReimbursementStatus, string> = {
  pending: 'warning',
  reimbursed: 'success',
  not_required: 'default',
};

export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  active: '生效',
  voided: '已作废',
};

export const EXPENSE_STATUS_OPTIONS: readonly SelectOption<ExpenseStatus>[] = EXPENSE_STATUSES.map(
  (value) => ({ value, label: EXPENSE_STATUS_LABELS[value] }),
);

export const EXPENSE_STATUS_TAG_COLORS: Record<ExpenseStatus, string> = {
  active: 'success',
  voided: 'default',
};

export const MATERIAL_CATEGORY_LABELS: Record<MaterialCategory, string> = {
  product: '产品资料',
  quote: '报价/方案',
  contract: '合同文件',
  voucher: '票据凭证',
  other: '其他资料',
};

export const MATERIAL_CATEGORY_OPTIONS: readonly SelectOption<MaterialCategory>[] =
  MATERIAL_CATEGORIES.map((value) => ({ value, label: MATERIAL_CATEGORY_LABELS[value] }));

export const MATERIAL_CATEGORY_TAG_COLORS: Record<MaterialCategory, string> = {
  product: 'blue',
  quote: 'cyan',
  contract: 'purple',
  voucher: 'orange',
  other: 'default',
};
