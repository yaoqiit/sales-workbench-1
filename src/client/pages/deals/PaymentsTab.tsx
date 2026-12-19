import { App as AntdApp, Button, Card, Input, Select } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  PAYMENT_LIST_SORT_FIELDS,
  type DealCustomerListItem,
  type DealListItem,
  type PaymentListData,
  type PaymentListItem,
  type PaymentListQuery,
  type PaymentListSortField,
} from '../../../shared/api';
import type { PaymentMethod, PaymentRecordStatus } from '../../../shared/domain';
import { PAYMENT_METHOD_OPTIONS, PAYMENT_RECORD_STATUS_OPTIONS } from '../../../shared/labels';
import { formatCents } from '../../../shared/money';
import { ApiClientError, dealApi, paymentApi } from '../../api';
import { ErrorState, LoadingState } from '../../components';
import { PaymentRecordsTable } from '../../components/PaymentTables';

const SORT_OPTIONS = [
  { value: 'paymentDate:desc', label: '回款日期（新→旧）' },
  { value: 'paymentDate:asc', label: '回款日期（旧→新）' },
  { value: 'amountCents:desc', label: '回款金额（高→低）' },
  { value: 'amountCents:asc', label: '回款金额（低→高）' },
  { value: 'createdAt:desc', label: '登记时间（新→旧）' },
  { value: 'createdAt:asc', label: '登记时间（旧→新）' },
] as const;

const DEFAULT_SORT = 'paymentDate:desc';

function parseSort(raw: string | null): {
  value: string;
  sortBy: PaymentListSortField;
  sortOrder: 'asc' | 'desc';
} {
  const matched = SORT_OPTIONS.find((option) => option.value === raw);
  if (matched !== undefined) {
    const [sortBy, sortOrder] = matched.value.split(':') as [PaymentListSortField, 'asc' | 'desc'];
    return { value: matched.value, sortBy, sortOrder };
  }
  return { value: DEFAULT_SORT, sortBy: 'paymentDate', sortOrder: 'desc' };
}

function parsePositiveInt(value: string | null, fallback: number): number {
  if (value === null || !/^\d+$/.test(value)) {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : fallback;
}

function parseOptionalId(value: string | null): number | undefined {
  if (value === null || !/^[1-9]\d*$/.test(value)) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function readQuery(searchParams: URLSearchParams): {
  query: PaymentListQuery;
  sortValue: string;
} {
  const statusParam = searchParams.get('prStatus');
  const status: PaymentRecordStatus = statusParam === 'voided' ? 'voided' : 'active';
  const methodParam = searchParams.get('prMethod');
  const method = PAYMENT_METHOD_OPTIONS.find((item) => item.value === methodParam)?.value;
  const sort = parseSort(searchParams.get('prSort'));
  const sortBy = PAYMENT_LIST_SORT_FIELDS.find((field) => field === sort.sortBy);
  return {
    sortValue: sort.value,
    query: {
      dateFrom: searchParams.get('prFrom')?.trim() || undefined,
      dateTo: searchParams.get('prTo')?.trim() || undefined,
      customerId: parseOptionalId(searchParams.get('prCustomer')),
      dealId: parseOptionalId(searchParams.get('prDeal')),
      method,
      status,
      sortBy,
      sortOrder: sort.sortOrder,
      page: parsePositiveInt(searchParams.get('prPage'), 1),
      pageSize: 20,
    },
  };
}

export interface PaymentsTabProps {
  refreshToken: number;
  onRegisterPayment(options?: { initialDealId?: number; initialCustomerId?: number }): void;
  onChanged(): void;
  onView(payment: PaymentListItem): void;
  onEdit(payment: PaymentListItem): void;
}

export function PaymentsTab({
  refreshToken,
  onRegisterPayment,
  onChanged,
  onView,
  onEdit,
}: PaymentsTabProps) {
  const { message, modal } = AntdApp.useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchKey = searchParams.toString();
  const { query, sortValue } = useMemo(
    () => readQuery(new URLSearchParams(searchKey)),
    [searchKey],
  );
  const [data, setData] = useState<PaymentListData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [customers, setCustomers] = useState<DealCustomerListItem[]>([]);
  const [deals, setDeals] = useState<DealListItem[]>([]);

  const updateParams = useCallback(
    (patch: Record<string, string | undefined>) => {
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(patch)) {
          if (value === undefined || value === '') {
            next.delete(key);
          } else {
            next.set(key, value);
          }
        }
        return next;
      });
    },
    [setSearchParams],
  );

  useEffect(() => {
    let cancelled = false;
    dealApi
      .listCustomers({ pageSize: 100 })
      .then((result) => {
        if (!cancelled) {
          setCustomers(result.items);
        }
      })
      .catch(() => undefined);
    dealApi
      .list({ pageSize: 100, sortBy: 'dealDate', sortOrder: 'desc' })
      .then((result) => {
        if (!cancelled) {
          setDeals(result.items);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [refreshToken]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    paymentApi
      .list(query)
      .then((result) => {
        if (!cancelled) {
          setData(result);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof ApiClientError ? error.message : '加载回款记录失败，请稍后重试',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [query, reloadKey, refreshToken]);

  const handleVoid = (payment: PaymentListItem) => {
    modal.confirm({
      title: '确认作废该笔回款？',
      content: `作废后该笔回款不再计入回款金额与冲抵结果（回款金额 ${formatCents(
        payment.amountCents,
      )} 元），记录将保留在“已作废”中，可后续恢复。`,
      okText: '确认作废',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await paymentApi.void(payment.id);
          message.success('回款记录已作废');
          onChanged();
        } catch (error) {
          message.error(
            error instanceof ApiClientError ? error.message : '作废回款失败，请稍后重试',
          );
        }
      },
    });
  };

  const handleRestore = (payment: PaymentListItem) => {
    modal.confirm({
      title: '确认恢复该笔回款？',
      content: '恢复后该笔回款将重新参与冲抵与统计；若金额超过当前未收总额将无法恢复。',
      okText: '确认恢复',
      cancelText: '取消',
      onOk: async () => {
        try {
          await paymentApi.restore(payment.id);
          message.success('回款记录已恢复');
          onChanged();
        } catch (error) {
          message.error(
            error instanceof ApiClientError ? error.message : '恢复回款失败，请稍后重试',
          );
        }
      },
    });
  };

  if (loading && data === null) {
    return <LoadingState tip="正在加载回款记录" />;
  }
  if (errorMessage !== null) {
    return (
      <ErrorState
        title="无法加载回款记录"
        message={errorMessage}
        onRetry={() => setReloadKey((value) => value + 1)}
      />
    );
  }

  const customerOptions = customers.map((item) => ({
    value: item.customerId,
    label: item.customerName,
  }));
  const dealOptions = deals
    .filter((item) => query.customerId === undefined || item.deal.customerId === query.customerId)
    .map((item) => ({
      value: item.deal.id,
      label: `${item.deal.name}（${item.customerName}）`,
    }));

  return (
    <Card className="ui-card">
      <div className="customer-toolbar">
        <Input
          className="payment-filter-date"
          type="date"
          aria-label="回款日期起"
          value={query.dateFrom ?? ''}
          onChange={(event) =>
            updateParams({ prFrom: event.target.value || undefined, prPage: undefined })
          }
        />
        <Input
          className="payment-filter-date"
          type="date"
          aria-label="回款日期止"
          value={query.dateTo ?? ''}
          onChange={(event) =>
            updateParams({ prTo: event.target.value || undefined, prPage: undefined })
          }
        />
        <Select
          className="payment-filter-select"
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="客户"
          value={query.customerId}
          options={customerOptions}
          onChange={(value) => {
            const next = value as number | undefined;
            updateParams({
              prCustomer: next === undefined ? undefined : String(next),
              prDeal: undefined,
              prPage: undefined,
            });
          }}
        />
        <Select
          className="payment-filter-select"
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="成交单"
          value={query.dealId}
          options={dealOptions}
          onChange={(value) => {
            const next = value as number | undefined;
            updateParams({
              prDeal: next === undefined ? undefined : String(next),
              prPage: undefined,
            });
          }}
        />
        <Select
          className="customer-toolbar-select"
          allowClear
          placeholder="回款方式"
          value={query.method}
          options={PAYMENT_METHOD_OPTIONS.map((option) => ({ ...option }))}
          onChange={(value) => {
            const next = value as PaymentMethod | undefined;
            updateParams({ prMethod: next, prPage: undefined });
          }}
        />
        <Select
          className="customer-toolbar-select"
          value={query.status}
          options={PAYMENT_RECORD_STATUS_OPTIONS.map((option) => ({ ...option }))}
          onChange={(value) => {
            const next = value as PaymentRecordStatus;
            updateParams({
              prStatus: next === 'active' ? undefined : next,
              prPage: undefined,
            });
          }}
        />
        <Select
          className="customer-toolbar-sort"
          value={sortValue}
          options={SORT_OPTIONS.map((option) => ({ ...option }))}
          onChange={(value) =>
            updateParams({ prSort: value === DEFAULT_SORT ? undefined : value, prPage: undefined })
          }
        />
        <Button type="primary" onClick={() => onRegisterPayment({})}>
          登记回款
        </Button>
      </div>
      <p className="customer-placeholder-text payment-footnote">
        仅生效回款参与冲抵与统计；系统按回款日期升序、同日按登记时间升序自动冲抵最早到期的回款计划。
      </p>
      <PaymentRecordsTable
        variant="global"
        payments={data?.items ?? []}
        loading={loading}
        pagination={{
          current: data?.page ?? query.page ?? 1,
          pageSize: data?.pageSize ?? 20,
          total: data?.total ?? 0,
          showSizeChanger: false,
          showTotal: (total) => `共 ${total} 条回款记录`,
          onChange: (page) => updateParams({ prPage: page <= 1 ? undefined : String(page) }),
        }}
        onView={onView}
        onEdit={onEdit}
        onVoid={handleVoid}
        onRestore={handleRestore}
      />
    </Card>
  );
}
