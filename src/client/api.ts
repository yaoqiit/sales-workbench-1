import type {
  ApiResponse,
  AuthSessionData,
  ChangePasswordData,
  ContactDeleteData,
  ContactDuplicateCheckData,
  ContactFormInput,
  ContactPhoneDuplicateCheckInput,
  ContactUpdateFormInput,
  CustomerDetailData,
  CustomerDuplicateCheckData,
  CustomerDuplicateCheckInput,
  CustomerFormInput,
  CustomerListData,
  CustomerListQuery,
  CustomerMetrics,
  CustomerOption,
  CustomerUpdateFormInput,
  DealCustomerListData,
  DealCustomerListQuery,
  DealDetailData,
  DealFormInput,
  DealListData,
  DealListQuery,
  DealOption,
  DealUpdateFormInput,
  ExpenseFormInput,
  ExpenseListData,
  ExpenseListQuery,
  ExpenseListItem,
  ExpenseUpdateFormInput,
  FollowUp,
  FollowUpDeleteData,
  FollowUpFormInput,
  FollowUpUpdateFormInput,
  LogoutData,
  MaterialCategory,
  MaterialDeleteData,
  MaterialListData,
  MaterialListQuery,
  MaterialListItem,
  MaterialUploadInput,
  PaymentCreateFormInput,
  PaymentListData,
  PaymentListQuery,
  PaymentListItem,
  PaymentUpdateFormInput,
  StatsReportData,
  StatsReportQuery,
  VoidDealInput,
  VoidDealResultData,
  WorkbenchData,
  WorkbenchQuery,
} from '../shared/api';
import type { Contact, Customer, Deal, Tag } from '../shared/domain';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type UnauthorizedHandler = (error: ApiClientError) => void;

let unauthorizedHandler: UnauthorizedHandler | undefined;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | undefined): void {
  unauthorizedHandler = handler;
}

interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  rawBody?: Blob;
  notifyUnauthorized?: boolean;
}

function isApiResponse(value: unknown): value is ApiResponse<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'ok' in value &&
    typeof (value as { ok?: unknown }).ok === 'boolean'
  );
}

async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.rawBody !== undefined) {
    headers['Content-Type'] = 'application/octet-stream';
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers,
      body:
        options.rawBody !== undefined
          ? options.rawBody
          : options.body === undefined
            ? undefined
            : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', '网络异常，请确认服务已启动后重试');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = undefined;
  }

  if (isApiResponse(payload)) {
    if (response.ok && payload.ok) {
      return payload.data as T;
    }
    if (!payload.ok) {
      const error = new ApiClientError(
        response.status,
        payload.error.code,
        payload.error.message,
        payload.error.details,
      );
      if (response.status === 401 && options.notifyUnauthorized !== false) {
        unauthorizedHandler?.(error);
      }
      throw error;
    }
  }

  const error = new ApiClientError(
    response.status,
    response.ok ? 'INVALID_RESPONSE' : `HTTP_${response.status}`,
    response.ok ? '服务返回数据格式不正确' : '请求失败，请稍后重试',
  );
  if (response.status === 401 && options.notifyUnauthorized !== false) {
    unauthorizedHandler?.(error);
  }
  throw error;
}

export const authApi = {
  login(username: string, password: string): Promise<AuthSessionData> {
    return apiRequest<AuthSessionData>('/api/auth/login', {
      method: 'POST',
      body: { username, password },
      notifyUnauthorized: false,
    });
  },
  logout(): Promise<LogoutData> {
    return apiRequest<LogoutData>('/api/auth/logout', {
      method: 'POST',
      body: {},
      notifyUnauthorized: false,
    });
  },
  me(): Promise<AuthSessionData> {
    return apiRequest<AuthSessionData>('/api/auth/me', { notifyUnauthorized: false });
  },
  changePassword(oldPassword: string, newPassword: string): Promise<ChangePasswordData> {
    return apiRequest<ChangePasswordData>('/api/auth/change-password', {
      method: 'POST',
      body: { oldPassword, newPassword },
    });
  },
};

function buildQueryString(query: CustomerListQuery): string {
  const search = new URLSearchParams();
  const entries: Array<[string, string | number | boolean | undefined]> = [
    ['keyword', query.keyword],
    ['stage', query.stage],
    ['intention', query.intention],
    ['source', query.source],
    ['tagId', query.tagId],
    ['archived', query.archived],
    ['sortBy', query.sortBy],
    ['sortOrder', query.sortOrder],
    ['page', query.page],
    ['pageSize', query.pageSize],
  ];
  for (const [key, value] of entries) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const serialized = search.toString();
  return serialized === '' ? '' : `?${serialized}`;
}

export const customerApi = {
  list(query: CustomerListQuery = {}): Promise<CustomerListData> {
    return apiRequest<CustomerListData>(`/api/customers${buildQueryString(query)}`);
  },
  options(): Promise<CustomerOption[]> {
    return apiRequest<CustomerOption[]>('/api/customers/options');
  },
  get(customerId: number): Promise<CustomerDetailData> {
    return apiRequest<CustomerDetailData>(`/api/customers/${customerId}`);
  },
  create(input: CustomerFormInput): Promise<Customer> {
    return apiRequest<Customer>('/api/customers', { method: 'POST', body: input });
  },
  update(customerId: number, input: CustomerUpdateFormInput): Promise<Customer> {
    return apiRequest<Customer>(`/api/customers/${customerId}`, { method: 'PATCH', body: input });
  },
  archive(customerId: number): Promise<Customer> {
    return apiRequest<Customer>(`/api/customers/${customerId}/archive`, {
      method: 'POST',
      body: {},
    });
  },
  restore(customerId: number): Promise<Customer> {
    return apiRequest<Customer>(`/api/customers/${customerId}/restore`, {
      method: 'POST',
      body: {},
    });
  },
  checkDuplicates(input: CustomerDuplicateCheckInput): Promise<CustomerDuplicateCheckData> {
    return apiRequest<CustomerDuplicateCheckData>('/api/customers/duplicate-check', {
      method: 'POST',
      body: input,
    });
  },
  getMetrics(customerId: number): Promise<CustomerMetrics> {
    return apiRequest<CustomerMetrics>(`/api/customers/${customerId}/metrics`);
  },
  listDeals(customerId: number): Promise<DealDetailData[]> {
    return apiRequest<DealDetailData[]>(`/api/customers/${customerId}/deals`);
  },
};

export const contactApi = {
  create(customerId: number, input: ContactFormInput): Promise<Contact> {
    return apiRequest<Contact>(`/api/customers/${customerId}/contacts`, {
      method: 'POST',
      body: input,
    });
  },
  update(contactId: number, input: ContactUpdateFormInput): Promise<Contact> {
    return apiRequest<Contact>(`/api/contacts/${contactId}`, { method: 'PATCH', body: input });
  },
  remove(contactId: number): Promise<ContactDeleteData> {
    return apiRequest<ContactDeleteData>(`/api/contacts/${contactId}`, { method: 'DELETE' });
  },
  checkPhoneDuplicates(input: ContactPhoneDuplicateCheckInput): Promise<ContactDuplicateCheckData> {
    return apiRequest<ContactDuplicateCheckData>('/api/contacts/duplicate-check', {
      method: 'POST',
      body: input,
    });
  },
};

export const tagApi = {
  list(): Promise<Tag[]> {
    return apiRequest<Tag[]>('/api/tags');
  },
  create(name: string): Promise<Tag> {
    return apiRequest<Tag>('/api/tags', { method: 'POST', body: { name } });
  },
};

type QueryEntry = [string, string | number | boolean | undefined];

function buildQuery(entries: readonly QueryEntry[]): string {
  const search = new URLSearchParams();
  for (const [key, value] of entries) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const serialized = search.toString();
  return serialized === '' ? '' : `?${serialized}`;
}

export const dealApi = {
  listCustomers(query: DealCustomerListQuery = {}): Promise<DealCustomerListData> {
    const qs = buildQuery([
      ['keyword', query.keyword],
      ['paymentStatus', query.paymentStatus],
      ['hasOverdue', query.hasOverdue],
      ['dealDateFrom', query.dealDateFrom],
      ['dealDateTo', query.dealDateTo],
      ['sortBy', query.sortBy],
      ['sortOrder', query.sortOrder],
      ['page', query.page],
      ['pageSize', query.pageSize],
    ]);
    return apiRequest<DealCustomerListData>(`/api/deals/customers${qs}`);
  },
  list(query: DealListQuery = {}): Promise<DealListData> {
    const qs = buildQuery([
      ['customerId', query.customerId],
      ['status', query.status],
      ['keyword', query.keyword],
      ['sortBy', query.sortBy],
      ['sortOrder', query.sortOrder],
      ['page', query.page],
      ['pageSize', query.pageSize],
    ]);
    return apiRequest<DealListData>(`/api/deals${qs}`);
  },
  options(): Promise<DealOption[]> {
    return apiRequest<DealOption[]>('/api/deals/options');
  },
  get(dealId: number): Promise<DealDetailData> {
    return apiRequest<DealDetailData>(`/api/deals/${dealId}`);
  },
  create(input: DealFormInput): Promise<Deal> {
    return apiRequest<Deal>('/api/deals', { method: 'POST', body: input });
  },
  update(dealId: number, input: DealUpdateFormInput): Promise<Deal> {
    return apiRequest<Deal>(`/api/deals/${dealId}`, { method: 'PATCH', body: input });
  },
  void(dealId: number, input: VoidDealInput = {}): Promise<VoidDealResultData> {
    return apiRequest<VoidDealResultData>(`/api/deals/${dealId}/void`, {
      method: 'POST',
      body: input,
    });
  },
};

export const paymentApi = {
  list(query: PaymentListQuery = {}): Promise<PaymentListData> {
    const qs = buildQuery([
      ['dateFrom', query.dateFrom],
      ['dateTo', query.dateTo],
      ['customerId', query.customerId],
      ['dealId', query.dealId],
      ['method', query.method],
      ['status', query.status],
      ['sortBy', query.sortBy],
      ['sortOrder', query.sortOrder],
      ['page', query.page],
      ['pageSize', query.pageSize],
    ]);
    return apiRequest<PaymentListData>(`/api/payments${qs}`);
  },
  get(paymentId: number): Promise<PaymentListItem> {
    return apiRequest<PaymentListItem>(`/api/payments/${paymentId}`);
  },
  create(input: PaymentCreateFormInput): Promise<PaymentListItem> {
    return apiRequest<PaymentListItem>('/api/payments', { method: 'POST', body: input });
  },
  update(paymentId: number, input: PaymentUpdateFormInput): Promise<PaymentListItem> {
    return apiRequest<PaymentListItem>(`/api/payments/${paymentId}`, {
      method: 'PATCH',
      body: input,
    });
  },
  void(paymentId: number): Promise<PaymentListItem> {
    return apiRequest<PaymentListItem>(`/api/payments/${paymentId}/void`, {
      method: 'POST',
      body: {},
    });
  },
  restore(paymentId: number): Promise<PaymentListItem> {
    return apiRequest<PaymentListItem>(`/api/payments/${paymentId}/restore`, {
      method: 'POST',
      body: {},
    });
  },
};

export const statsApi = {
  report(query: StatsReportQuery = {}): Promise<StatsReportData> {
    const qs = buildQuery([
      ['month', query.month],
      ['period', query.period],
    ]);
    return apiRequest<StatsReportData>(`/api/stats/report${qs}`);
  },
};

export const followUpApi = {
  list(customerId: number): Promise<FollowUp[]> {
    return apiRequest<FollowUp[]>(`/api/customers/${customerId}/follow-ups`);
  },
  create(customerId: number, input: FollowUpFormInput): Promise<FollowUp> {
    return apiRequest<FollowUp>(`/api/customers/${customerId}/follow-ups`, {
      method: 'POST',
      body: input,
    });
  },
  update(followUpId: number, input: FollowUpUpdateFormInput): Promise<FollowUp> {
    return apiRequest<FollowUp>(`/api/follow-ups/${followUpId}`, {
      method: 'PATCH',
      body: input,
    });
  },
  remove(followUpId: number): Promise<FollowUpDeleteData> {
    return apiRequest<FollowUpDeleteData>(`/api/follow-ups/${followUpId}`, {
      method: 'DELETE',
    });
  },
};

export const expenseApi = {
  list(query: ExpenseListQuery = {}): Promise<ExpenseListData> {
    const qs = buildQuery([
      ['dateFrom', query.dateFrom],
      ['dateTo', query.dateTo],
      ['category', query.category],
      ['customerId', query.customerId],
      ['dealId', query.dealId],
      ['payer', query.payer],
      ['reimbursementStatus', query.reimbursementStatus],
      ['attribution', query.attribution],
      ['status', query.status],
      ['keyword', query.keyword],
      ['sortBy', query.sortBy],
      ['sortOrder', query.sortOrder],
      ['page', query.page],
      ['pageSize', query.pageSize],
    ]);
    return apiRequest<ExpenseListData>(`/api/expenses${qs}`);
  },
  get(expenseId: number): Promise<ExpenseListItem> {
    return apiRequest<ExpenseListItem>(`/api/expenses/${expenseId}`);
  },
  create(input: ExpenseFormInput): Promise<ExpenseListItem> {
    return apiRequest<ExpenseListItem>('/api/expenses', { method: 'POST', body: input });
  },
  update(expenseId: number, input: ExpenseUpdateFormInput): Promise<ExpenseListItem> {
    return apiRequest<ExpenseListItem>(`/api/expenses/${expenseId}`, {
      method: 'PATCH',
      body: input,
    });
  },
  void(expenseId: number): Promise<ExpenseListItem> {
    return apiRequest<ExpenseListItem>(`/api/expenses/${expenseId}/void`, {
      method: 'POST',
      body: {},
    });
  },
  restore(expenseId: number): Promise<ExpenseListItem> {
    return apiRequest<ExpenseListItem>(`/api/expenses/${expenseId}/restore`, {
      method: 'POST',
      body: {},
    });
  },
};

export const workbenchApi = {
  get(query: WorkbenchQuery = {}): Promise<WorkbenchData> {
    const qs = buildQuery([['month', query.month]]);
    return apiRequest<WorkbenchData>(`/api/workbench${qs}`);
  },
};

export const materialApi = {
  list(query: MaterialListQuery = {}): Promise<MaterialListData> {
    const qs = buildQuery([
      ['keyword', query.keyword],
      ['category', query.category],
      ['customerId', query.customerId],
      ['page', query.page],
      ['pageSize', query.pageSize],
    ]);
    return apiRequest<MaterialListData>(`/api/materials${qs}`);
  },
  upload(input: MaterialUploadInput, file: Blob): Promise<MaterialListItem> {
    const qs = buildQuery([
      ['fileName', input.fileName],
      ['name', input.name],
      ['category', input.category],
      ['customerId', input.customerId ?? undefined],
      ['remark', input.remark],
    ]);
    return apiRequest<MaterialListItem>(`/api/materials${qs}`, {
      method: 'POST',
      rawBody: file,
    });
  },
  downloadUrl(materialId: number): string {
    return `/api/materials/${materialId}/download`;
  },
  remove(materialId: number): Promise<MaterialDeleteData> {
    return apiRequest<MaterialDeleteData>(`/api/materials/${materialId}`, {
      method: 'DELETE',
    });
  },
};

export type { MaterialCategory };
