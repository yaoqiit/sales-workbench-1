import { Button, Card, Input, Select, Space, Table, type TableProps } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  DEAL_CUSTOMER_SORT_FIELDS,
  LIST_SORT_ORDERS,
  type DealCustomerListItem,
  type DealCustomerListData,
  type DealCustomerListQuery,
  type DealCustomerSortField,
  type ListSortOrder,
} from '../../../shared/api';
import type { PaymentStatus } from '../../../shared/domain';
import { DEAL_CUSTOMER_SORT_OPTIONS, PAYMENT_STATUS_OPTIONS } from '../../../shared/labels';
import { ApiClientError, dealApi } from '../../api';
import { EmptyState, ErrorState, LoadingState } from '../../components';
import { PaymentStatusTag } from '../../components/PaymentTables';
import { formatAmount, formatDateOnly } from '../../format';

const DEFAULT_SORT = 'receivableCents:desc';

function parseSort(raw: string | null): {
  value: string;
  sortBy: DealCustomerSortField;
  sortOrder: ListSortOrder;
} {
  const matched = DEAL_CUSTOMER_SORT_OPTIONS.find((option) => option.value === raw);
  if (matched !== undefined) {
    const [sortBy, sortOrder] = matched.value.split(':') as [DealCustomerSortField, ListSortOrder];
    return { value: matched.value, sortBy, sortOrder };
  }
  return {
    value: DEFAULT_SORT,
    sortBy: 'receivableCents',
    sortOrder: 'desc',
  };
}

function parsePositiveInt(value: string | null, fallback: number): number {
  if (value === null || !/^\d+$/.test(value)) {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : fallback;
}

function readQuery(searchParams: URLSearchParams): {
  query: DealCustomerListQuery;
  sortValue: string;
} {
  const keyword = searchParams.get('dcKeyword')?.trim() ?? '';
  const statusParam = searchParams.get('dcStatus');
  const paymentStatus = PAYMENT_STATUS_OPTIONS.find((item) => item.value === statusParam)?.value;
  const overdueParam = searchParams.get('dcOverdue');
  const hasOverdue = overdueParam === 'true' ? true : overdueParam === 'false' ? false : undefined;
  const dealDateFrom = searchParams.get('dcFrom')?.trim() || undefined;
  const dealDateTo = searchParams.get('dcTo')?.trim() || undefined;
  const sort = parseSort(searchParams.get('dcSort'));
  const sortBy = DEAL_CUSTOMER_SORT_FIELDS.find((field) => field === sort.sortBy);
  const sortOrder = LIST_SORT_ORDERS.find((order) => order === sort.sortOrder);
  return {
    sortValue: sort.value,
    query: {
      keyword: keyword === '' ? undefined : keyword,
      paymentStatus,
      hasOverdue,
      dealDateFrom,
      dealDateTo,
      sortBy,
      sortOrder,
      page: parsePositiveInt(searchParams.get('dcPage'), 1),
      pageSize: 20,
    },
  };
}

export interface DealCustomersTabProps {
  refreshToken: number;
  onRegisterPayment(options: { initialCustomerId?: number }): void;
}

export function DealCustomersTab({ refreshToken, onRegisterPayment }: DealCustomersTabProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const searchKey = searchParams.toString();
  const { query, sortValue } = useMemo(
    () => readQuery(new URLSearchParams(searchKey)),
    [searchKey],
  );
  const [data, setData] = useState<DealCustomerListData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [keywordInput, setKeywordInput] = useState(query.keyword ?? '');

  useEffect(() => {
    setKeywordInput(query.keyword ?? '');
  }, [query.keyword]);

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
    setLoading(true);
    setErrorMessage(null);
    dealApi
      .listCustomers(query)
      .then((result) => {
        if (!cancelled) {
          setData(result);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof ApiClientError ? error.message : '加载成交客户失败，请稍后重试',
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

  const columns: NonNullable<TableProps<DealCustomerListItem>['columns']> = [
    {
      title: '客户名称',
      dataIndex: 'customerName',
      key: 'customerName',
      width: 160,
      fixed: 'left',
      render: (value: string, record) => (
        <Link to={`/customers/${record.customerId}?tab=deals`}>{value}</Link>
      ),
    },
    { title: '成交单数', dataIndex: 'dealCount', key: 'dealCount', width: 88, align: 'right' },
    {
      title: '累计成交金额（元）',
      dataIndex: 'totalDealAmountCents',
      key: 'totalDealAmountCents',
      width: 150,
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
    {
      title: '累计已回款（元）',
      dataIndex: 'totalPaidCents',
      key: 'totalPaidCents',
      width: 140,
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
    {
      title: '待收金额（元）',
      dataIndex: 'receivableCents',
      key: 'receivableCents',
      width: 130,
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
    {
      title: '逾期金额（元）',
      dataIndex: 'overdueCents',
      key: 'overdueCents',
      width: 130,
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
    {
      title: '回款状态',
      dataIndex: 'paymentStatus',
      key: 'paymentStatus',
      width: 100,
      render: (value: PaymentStatus) => <PaymentStatusTag status={value} />,
    },
    {
      title: '最近成交日期',
      dataIndex: 'lastDealDate',
      key: 'lastDealDate',
      width: 124,
      render: (value: string | null) => formatDateOnly(value),
    },
    {
      title: '最近回款日期',
      dataIndex: 'lastPaymentDate',
      key: 'lastPaymentDate',
      width: 124,
      render: (value: string | null) => formatDateOnly(value),
    },
    {
      title: '下次应收日期',
      dataIndex: 'nextDueDate',
      key: 'nextDueDate',
      width: 124,
      render: (value: string | null) => formatDateOnly(value),
    },
    {
      title: '关联费用（元）',
      dataIndex: 'associatedExpenseCents',
      key: 'associatedExpenseCents',
      width: 130,
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
    {
      title: '净贡献（元）',
      dataIndex: 'netContributionCents',
      key: 'netContributionCents',
      width: 130,
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
    {
      title: '操作',
      key: 'actions',
      width: 170,
      fixed: 'right',
      render: (_value, record) => (
        <Space size={0} wrap>
          <Button
            type="link"
            size="small"
            disabled={record.paymentStatus === 'settled' || record.receivableCents <= 0}
            onClick={() => onRegisterPayment({ initialCustomerId: record.customerId })}
          >
            登记回款
          </Button>
          <Link to={`/customers/${record.customerId}?tab=deals`}>
            <Button type="link" size="small">
              查看详情
            </Button>
          </Link>
        </Space>
      ),
    },
  ];

  if (loading && data === null) {
    return <LoadingState tip="正在加载成交客户" />;
  }
  if (errorMessage !== null) {
    return (
      <ErrorState
        title="无法加载成交客户"
        message={errorMessage}
        onRetry={() => setReloadKey((value) => value + 1)}
      />
    );
  }

  return (
    <Card className="ui-card">
      <div className="customer-toolbar">
        <Input.Search
          className="customer-toolbar-search"
          allowClear
          placeholder="搜索客户名称"
          value={keywordInput}
          onChange={(event) => setKeywordInput(event.target.value)}
          onSearch={(value) =>
            updateParams({ dcKeyword: value.trim() || undefined, dcPage: undefined })
          }
        />
        <Select
          className="customer-toolbar-select"
          allowClear
          placeholder="回款状态"
          value={query.paymentStatus}
          options={PAYMENT_STATUS_OPTIONS.map((option) => ({ ...option }))}
          onChange={(value) => updateParams({ dcStatus: value, dcPage: undefined })}
        />
        <Select
          className="customer-toolbar-select"
          allowClear
          placeholder="是否有逾期"
          value={query.hasOverdue === undefined ? undefined : query.hasOverdue ? 'true' : 'false'}
          options={[
            { value: 'true', label: '有逾期' },
            { value: 'false', label: '无逾期' },
          ]}
          onChange={(value) => updateParams({ dcOverdue: value, dcPage: undefined })}
        />
        <Input
          className="payment-filter-date"
          type="date"
          aria-label="成交日期起"
          value={query.dealDateFrom ?? ''}
          onChange={(event) =>
            updateParams({ dcFrom: event.target.value || undefined, dcPage: undefined })
          }
        />
        <Input
          className="payment-filter-date"
          type="date"
          aria-label="成交日期止"
          value={query.dealDateTo ?? ''}
          onChange={(event) =>
            updateParams({ dcTo: event.target.value || undefined, dcPage: undefined })
          }
        />
        <Select
          className="customer-toolbar-sort"
          value={sortValue}
          options={DEAL_CUSTOMER_SORT_OPTIONS.map((option) => ({ ...option }))}
          onChange={(value) =>
            updateParams({ dcSort: value === DEFAULT_SORT ? undefined : value, dcPage: undefined })
          }
        />
      </div>
      <p className="customer-placeholder-text payment-footnote">
        口径说明：关联费用仅统计明确关联到该客户或其成交单的生效费用；净贡献 = 累计回款 −
        关联费用，仅作复盘参考。回款状态按客户名下全部生效成交单实时计算。
      </p>
      <Table<DealCustomerListItem>
        rowKey="customerId"
        loading={loading}
        dataSource={data?.items ?? []}
        columns={columns}
        scroll={{ x: 1890 }}
        pagination={{
          current: data?.page ?? query.page ?? 1,
          pageSize: data?.pageSize ?? 20,
          total: data?.total ?? 0,
          showSizeChanger: false,
          showTotal: (total) => `共 ${total} 个成交客户`,
          onChange: (page) => updateParams({ dcPage: page <= 1 ? undefined : String(page) }),
        }}
        locale={{
          emptyText: (
            <EmptyState
              title="暂无成交客户"
              description="客户创建生效成交单后，将在此按客户汇总成交与回款情况。"
            />
          ),
        }}
      />
    </Card>
  );
}
