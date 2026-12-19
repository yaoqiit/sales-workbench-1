export const CUSTOMER_TYPES = ['enterprise', 'individual'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export const CUSTOMER_STAGES = ['potential', 'following', 'won', 'paused', 'lost'] as const;
export type CustomerStage = (typeof CUSTOMER_STAGES)[number];

export const CUSTOMER_INTENTIONS = ['high', 'medium', 'low'] as const;
export type CustomerIntention = (typeof CUSTOMER_INTENTIONS)[number];

export const CUSTOMER_SOURCES = [
  'referral',
  'online',
  'exhibition',
  'cold_call',
  'cold_visit',
  'other',
] as const;
export type CustomerSource = (typeof CUSTOMER_SOURCES)[number];

export const FOLLOW_UP_METHODS = ['phone', 'wechat', 'meeting', 'email', 'other'] as const;
export type FollowUpMethod = (typeof FOLLOW_UP_METHODS)[number];

export const DEAL_STATUSES = ['active', 'voided'] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];

export const PAYMENT_METHODS = [
  'bank_transfer',
  'wechat',
  'alipay',
  'cash',
  'acceptance_bill',
  'other',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_RECORD_STATUSES = ['active', 'voided'] as const;
export type PaymentRecordStatus = (typeof PAYMENT_RECORD_STATUSES)[number];

export const PAYMENT_STATUSES = ['unpaid', 'partial', 'settled', 'overdue'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export type PlanStatus = PaymentStatus;

export const EXPENSE_CATEGORIES = [
  'business_entertainment',
  'travel',
  'gift',
  'sample',
  'promotion',
  'office_communication',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_PAYERS = ['personal_advance', 'personal_self', 'company_direct'] as const;
export type ExpensePayer = (typeof EXPENSE_PAYERS)[number];

export const REIMBURSEMENT_STATUSES = ['pending', 'reimbursed', 'not_required'] as const;
export type ReimbursementStatus = (typeof REIMBURSEMENT_STATUSES)[number];

export const EXPENSE_STATUSES = ['active', 'voided'] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export interface Account {
  id: number;
  username: string;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: number;
  accountId: number;
  name: string;
  type: CustomerType;
  stage: CustomerStage;
  intention: CustomerIntention;
  source: CustomerSource;
  industry: string;
  lostReason: string | null;
  remark: string;
  lastFollowUpAt: string | null;
  nextFollowUpDate: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Contact {
  id: number;
  accountId: number;
  customerId: number;
  name: string;
  phone: string | null;
  wechat: string;
  roleTitle: string;
  isPrimary: boolean;
  remark: string;
  createdAt: string;
  updatedAt: string;
}

export interface FollowUp {
  id: number;
  accountId: number;
  customerId: number;
  dealId: number | null;
  followUpAt: string;
  method: FollowUpMethod;
  content: string;
  feedback: string;
  nextFollowUpDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Deal {
  id: number;
  accountId: number;
  customerId: number;
  name: string;
  dealDate: string;
  amountCents: number;
  remark: string;
  status: DealStatus;
  voidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentPlan {
  id: number;
  accountId: number;
  dealId: number;
  name: string;
  amountCents: number;
  dueDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: number;
  accountId: number;
  dealId: number;
  paymentDate: string;
  amountCents: number;
  method: PaymentMethod;
  referenceNo: string;
  remark: string;
  status: PaymentRecordStatus;
  voidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Expense {
  id: number;
  accountId: number;
  customerId: number | null;
  dealId: number | null;
  expenseDate: string;
  category: ExpenseCategory;
  amountCents: number;
  description: string;
  payer: ExpensePayer;
  reimbursementStatus: ReimbursementStatus;
  merchant: string;
  remark: string;
  status: ExpenseStatus;
  voidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Tag {
  id: number;
  accountId: number;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export const MATERIAL_CATEGORIES = ['product', 'quote', 'contract', 'voucher', 'other'] as const;
export type MaterialCategory = (typeof MATERIAL_CATEGORIES)[number];

export interface Material {
  id: number;
  accountId: number;
  customerId: number | null;
  name: string;
  category: MaterialCategory;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  remark: string;
  createdAt: string;
  updatedAt: string;
}
