import type { DealLedger } from './calculations';
import type {
  Account,
  Contact,
  Customer,
  CustomerIntention,
  CustomerSource,
  CustomerStage,
  CustomerType,
  Deal,
  DealStatus,
  Expense,
  ExpenseCategory,
  ExpensePayer,
  ExpenseStatus,
  FollowUp,
  FollowUpMethod,
  Material,
  MaterialCategory,
  PaymentMethod,
  PaymentRecord,
  PaymentRecordStatus,
  PaymentStatus,
  ReimbursementStatus,
  Tag,
} from './domain';

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: ApiErrorBody };

export interface HealthData {
  status: 'ok';
  service: 'sales-workbench';
  database: 'ok';
  serverTime: string;
}

export interface AuthSessionData {
  account: Account;
  expiresAt: string;
}

export interface LogoutData {
  loggedOut: true;
}

export interface ChangePasswordData {
  changed: true;
}

/** 本会话已实现的客户列表排序字段；累计成交/累计回款排序待后续会话补齐 */
export const CUSTOMER_LIST_SORT_FIELDS = [
  'updatedAt',
  'lastFollowUpAt',
  'nextFollowUpDate',
  'createdAt',
] as const;
export type CustomerListSortField = (typeof CUSTOMER_LIST_SORT_FIELDS)[number];

export const CUSTOMER_LIST_SORT_ORDERS = ['asc', 'desc'] as const;
export type CustomerListSortOrder = (typeof CUSTOMER_LIST_SORT_ORDERS)[number];

export interface CustomerListQuery {
  keyword?: string;
  stage?: CustomerStage;
  intention?: CustomerIntention;
  source?: CustomerSource;
  tagId?: number;
  archived?: boolean;
  sortBy?: CustomerListSortField;
  sortOrder?: CustomerListSortOrder;
  overdueFollowUp?: boolean;
  page?: number;
  pageSize?: number;
  /**
   * 预留：依赖成交单模块的筛选条件，本会话不生效
   * dealStatus?: 'all' | 'won' | 'not_won';
   */
}

export interface CustomerListItem extends Customer {
  tags: Tag[];
  primaryContact: Contact | null;
  /**
   * 预留：依赖成交与回款模块的列表列，本会话不返回
   * totalDealAmountCents?: number;
   * totalPaidCents?: number;
   */
}

export interface CustomerListData {
  items: CustomerListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CustomerMetrics {
  customerId: number;
  customerName: string;
  dealCount: number;
  totalDealAmountCents: number;
  totalPaidCents: number;
  receivableCents: number;
  overdueCents: number;
  paymentStatus: PaymentStatus | null;
  associatedExpenseCents: number;
  netContributionCents: number;
  lastDealDate: string | null;
  lastPaymentDate: string | null;
  nextDueDate: string | null;
}

export interface CustomerDetailData {
  customer: Customer;
  tags: Tag[];
  contacts: Contact[];
  metrics: CustomerMetrics;
}

export interface FollowUpFormInput {
  followUpAt: string;
  method: FollowUpMethod;
  content: string;
  feedback?: string;
  nextFollowUpDate?: string | null;
  dealId?: number | null;
}

export interface FollowUpUpdateFormInput {
  followUpAt?: string;
  method?: FollowUpMethod;
  content?: string;
  feedback?: string;
  nextFollowUpDate?: string | null;
  dealId?: number | null;
}

export interface FollowUpDeleteData {
  deleted: true;
}

export interface FollowUpReminderItem {
  customerId: number;
  customerName: string;
  stage: CustomerStage;
  intention: CustomerIntention;
  lastFollowUpAt: string | null;
  nextFollowUpDate: string;
  overdueDays: number;
}

export interface FollowUpRemindersData {
  todayFollowUps: FollowUpReminderItem[];
  overdueFollowUps: FollowUpReminderItem[];
}

export type { FollowUp, MaterialCategory };

export interface CustomerDuplicateNameMatch {
  id: number;
  name: string;
  stage: CustomerStage;
}

export interface CustomerDuplicatePhoneMatch {
  customerId: number;
  customerName: string;
  contactId: number;
  contactName: string;
  phone: string;
}

export interface CustomerDuplicateCheckInput {
  name?: string;
  phone?: string | null;
  excludeCustomerId?: number;
}

export interface CustomerDuplicateCheckData {
  possibleDuplicate: boolean;
  nameMatches: CustomerDuplicateNameMatch[];
  phoneMatches: CustomerDuplicatePhoneMatch[];
}

export interface ContactPhoneMatch {
  customerId: number;
  customerName: string;
  contactId: number;
  contactName: string;
  phone: string;
}

export interface ContactPhoneDuplicateCheckInput {
  customerId: number;
  phone?: string | null;
  excludeContactId?: number;
}

export interface ContactDuplicateCheckData {
  possibleDuplicate: boolean;
  sameCustomerMatches: ContactPhoneMatch[];
  otherCustomerMatches: ContactPhoneMatch[];
}

export interface ContactDeleteData {
  deleted: true;
}

export interface CustomerFormInput {
  name: string;
  type?: CustomerType;
  stage?: CustomerStage;
  intention?: CustomerIntention;
  source?: CustomerSource;
  industry?: string;
  lostReason?: string | null;
  remark?: string;
  tagIds?: number[];
}

export interface CustomerUpdateFormInput {
  name?: string;
  type?: CustomerType;
  stage?: CustomerStage;
  intention?: CustomerIntention;
  source?: CustomerSource;
  industry?: string;
  lostReason?: string | null;
  remark?: string;
  tagIds?: number[];
}

export interface ContactFormInput {
  name: string;
  phone?: string | null;
  wechat?: string;
  roleTitle?: string;
  isPrimary?: boolean;
  remark?: string;
}

export interface ContactUpdateFormInput {
  name?: string;
  phone?: string | null;
  wechat?: string;
  roleTitle?: string;
  isPrimary?: boolean;
  remark?: string;
}

export const PAYMENT_LIST_SORT_FIELDS = ['paymentDate', 'amountCents', 'createdAt'] as const;
export type PaymentListSortField = (typeof PAYMENT_LIST_SORT_FIELDS)[number];

export const LIST_SORT_ORDERS = ['asc', 'desc'] as const;
export type ListSortOrder = (typeof LIST_SORT_ORDERS)[number];

export interface PaymentListQuery {
  dateFrom?: string;
  dateTo?: string;
  customerId?: number;
  dealId?: number;
  method?: PaymentMethod;
  status?: PaymentRecordStatus;
  sortBy?: PaymentListSortField;
  sortOrder?: ListSortOrder;
  page?: number;
  pageSize?: number;
}

export interface PaymentAllocationItem {
  planId: number;
  planIndex: number;
  planDisplayName: string;
  amountCents: number;
}

export interface PaymentListItem extends PaymentRecord {
  customerId: number;
  customerName: string;
  dealName: string;
  dealStatus: DealStatus;
  dealAmountCents: number;
  dealOutstandingCents: number;
  /** 编辑已生效回款（PAY-R4）或恢复已作废回款时可填写的金额上限 */
  editableMaxAmountCents: number;
  allocations: PaymentAllocationItem[];
  unallocatedCents: number;
  allocationSummary: string;
}

export interface PaymentListData {
  items: PaymentListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PaymentCreateFormInput {
  dealId: number;
  paymentDate: string;
  amountCents: number;
  method: PaymentMethod;
  referenceNo?: string;
  remark?: string;
}

export interface PaymentUpdateFormInput {
  paymentDate?: string;
  amountCents?: number;
  method?: PaymentMethod;
  referenceNo?: string;
  remark?: string;
}

export const DEAL_CUSTOMER_SORT_FIELDS = [
  'receivableCents',
  'totalDealAmountCents',
  'totalPaidCents',
  'lastDealDate',
] as const;
export type DealCustomerSortField = (typeof DEAL_CUSTOMER_SORT_FIELDS)[number];

export interface DealCustomerListQuery {
  keyword?: string;
  paymentStatus?: PaymentStatus;
  hasOverdue?: boolean;
  dealDateFrom?: string;
  dealDateTo?: string;
  sortBy?: DealCustomerSortField;
  sortOrder?: ListSortOrder;
  page?: number;
  pageSize?: number;
}

export interface DealCustomerListItem extends CustomerMetrics {
  paymentStatus: PaymentStatus;
}

export interface DealCustomerListData {
  items: DealCustomerListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export const DEAL_LIST_SORT_FIELDS = [
  'dealDate',
  'amountCents',
  'outstandingCents',
  'createdAt',
] as const;
export type DealListSortField = (typeof DEAL_LIST_SORT_FIELDS)[number];

export interface DealListQuery {
  customerId?: number;
  status?: DealStatus;
  keyword?: string;
  sortBy?: DealListSortField;
  sortOrder?: ListSortOrder;
  page?: number;
  pageSize?: number;
}

export interface DealListItem {
  deal: Deal;
  customerName: string;
  paymentStatus: PaymentStatus;
  totalPaidCents: number;
  outstandingCents: number;
  overdueCents: number;
  expectedSettleDate: string | null;
  activePaymentCount: number;
}

export interface DealListData {
  items: DealListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PaymentPlanFormInput {
  name?: string;
  amountCents: number;
  dueDate: string;
}

export interface DealFormInput {
  customerId: number;
  name: string;
  dealDate: string;
  amountCents: number;
  remark?: string;
  plans?: PaymentPlanFormInput[];
}

export interface DealUpdateFormInput {
  name?: string;
  dealDate?: string;
  amountCents?: number;
  remark?: string;
  plans?: PaymentPlanFormInput[];
}

export interface VoidDealInput {
  fallbackStage?: 'following' | 'paused' | 'lost';
  fallbackLostReason?: string;
}

export interface VoidDealResultData {
  deal: Deal;
  customer: Customer;
  unlinkedExpenseCount: number;
}

export interface DealDetailData {
  deal: Deal;
  customerName: string;
  customerStage: CustomerStage;
  customerActiveDealCount: number;
  expectedSettleDate: string | null;
  ledger: DealLedger;
  associatedExpenseCents: number;
  netContributionCents: number;
  activePaymentCount: number;
  payments: PaymentListItem[];
}

export interface PaymentPlanReminderData {
  planId: number;
  planIndex: number;
  planName: string;
  dealId: number;
  dealName: string;
  customerId: number;
  customerName: string;
  dueDate: string;
  outstandingCents: number;
  overdueDays: number;
  daysUntilDue: number;
}

export const CONTRIBUTION_PERIODS = ['all', 'month'] as const;
export type ContributionPeriod = (typeof CONTRIBUTION_PERIODS)[number];

export interface MonthlyOverviewData {
  month: string;
  newCustomersCount: number;
  followUpCount: number;
  dealAmountCents: number;
  paymentAmountCents: number;
  receivableBalanceCents: number;
  overdueAmountCents: number;
  expenseAmountCents: number;
  /** 本月回款金额 − 本月销售费用（可能为负），仅作复盘参考，非利润 */
  netContributionCents: number;
}

export interface CustomerStageDistributionItem {
  stage: CustomerStage;
  count: number;
}

export interface CustomerStageDistributionData {
  total: number;
  items: CustomerStageDistributionItem[];
}

export interface ExpenseCategoryBreakdownItem {
  category: ExpenseCategory;
  amountCents: number;
}

export interface ExpenseCategoryBreakdownData {
  month: string;
  totalCents: number;
  items: ExpenseCategoryBreakdownItem[];
}

export interface CustomerContributionRankingItem {
  customerId: number;
  customerName: string;
  /** 全部周期为累计回款；按月份为所选月份回款 */
  paidCents: number;
  /** 全部周期为累计关联费用；按月份为所选月份关联费用 */
  associatedExpenseCents: number;
  /** 回款 − 关联费用，仅作复盘参考，非利润 */
  netContributionCents: number;
}

export interface CustomerContributionRankingData {
  period: ContributionPeriod;
  month: string | null;
  items: CustomerContributionRankingItem[];
}

export interface PaymentDueBucketData {
  amountCents: number;
  count: number;
  items: PaymentPlanReminderData[];
}

export interface PaymentDueSummaryData {
  today: string;
  overdue: PaymentDueBucketData;
  dueIn7Days: PaymentDueBucketData;
  dueIn8To30Days: PaymentDueBucketData;
}

export interface StatsReportQuery {
  month?: string;
  period?: ContributionPeriod;
}

export interface StatsReportData {
  month: string;
  overview: MonthlyOverviewData;
  customerStages: CustomerStageDistributionData;
  expenseCategories: ExpenseCategoryBreakdownData;
  customerContributions: CustomerContributionRankingData;
  paymentDue: PaymentDueSummaryData;
}

export interface CustomerOption {
  id: number;
  name: string;
  stage: CustomerStage;
  intention: CustomerIntention;
}

export interface DealOption {
  id: number;
  name: string;
  customerId: number;
  customerName: string;
  dealDate: string;
  amountCents: number;
}

export const EXPENSE_LIST_SORT_FIELDS = ['expenseDate', 'amountCents', 'createdAt'] as const;
export type ExpenseListSortField = (typeof EXPENSE_LIST_SORT_FIELDS)[number];
export type ExpenseAttributionFilter = 'all' | 'attributed' | 'unattributed';

export interface ExpenseListQuery {
  dateFrom?: string;
  dateTo?: string;
  category?: ExpenseCategory;
  customerId?: number;
  dealId?: number;
  payer?: ExpensePayer;
  reimbursementStatus?: ReimbursementStatus;
  attribution?: ExpenseAttributionFilter;
  status?: ExpenseStatus;
  keyword?: string;
  sortBy?: ExpenseListSortField;
  sortOrder?: ListSortOrder;
  page?: number;
  pageSize?: number;
}

export interface ExpenseListItem extends Expense {
  customerName: string | null;
  dealName: string | null;
}

export interface ExpenseSummaryData {
  totalCents: number;
  attributedCents: number;
  unattributedCents: number;
  pendingReimbursementCents: number;
  totalCount: number;
}

export interface ExpenseListData {
  items: ExpenseListItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: ExpenseSummaryData;
}

export interface ExpenseFormInput {
  expenseDate: string;
  category: ExpenseCategory;
  amountCents: number;
  description: string;
  customerId?: number | null;
  dealId?: number | null;
  payer?: ExpensePayer;
  reimbursementStatus?: ReimbursementStatus;
  merchant?: string;
  remark?: string;
}

export type ExpenseUpdateFormInput = Partial<ExpenseFormInput>;

export interface PendingReimbursementItem extends Expense {
  customerName: string | null;
  dealName: string | null;
}

export interface WorkbenchReminders {
  todayFollowUps: FollowUpReminderItem[];
  overdueFollowUps: FollowUpReminderItem[];
  upcomingPayments: PaymentPlanReminderData[];
  overduePayments: PaymentPlanReminderData[];
  pendingReimbursements: {
    totalCents: number;
    items: PendingReimbursementItem[];
  };
}

export interface WorkbenchData {
  month: string;
  overview: MonthlyOverviewData;
  reminders: WorkbenchReminders;
}

export interface WorkbenchQuery {
  month?: string;
}

export interface MaterialListQuery {
  keyword?: string;
  category?: MaterialCategory;
  customerId?: number;
  page?: number;
  pageSize?: number;
}

export interface MaterialListItem extends Material {
  customerName: string | null;
}

export interface MaterialListData {
  items: MaterialListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface MaterialUploadInput {
  fileName: string;
  name?: string;
  category: MaterialCategory;
  customerId?: number | null;
  remark?: string;
}

export interface MaterialDeleteData {
  deleted: true;
}

export function ok<T>(data: T): ApiResponse<T> {
  return { ok: true, data };
}

export function fail(code: string, message: string, details?: unknown): ApiResponse<never> {
  if (details === undefined) {
    return { ok: false, error: { code, message } };
  }
  return { ok: false, error: { code, message, details } };
}
