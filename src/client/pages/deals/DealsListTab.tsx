import { Card, Input, Select, Table, type TableProps } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { DealListItem, DealListData, DealListQuery } from '../../../shared/api';
import type { PaymentStatus } from '../../../shared/domain';
import { DEAL_STATUS_OPTIONS } from '../../../shared/labels';
import { ApiClientError, dealApi } from '../../api';
import { EmptyState, ErrorState, LoadingState } from '../../components';
import { DealStatusTag, PaymentStatusTag } from '../../components/PaymentTables';
import { formatAmount, formatDateOnly } from '../../format';

function parsePositiveInt(value: string | null, fallback: number): number {
  if (value === null || !/^\d+$/.test(value)) {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : fallback;
}

function readQuery(searchParams: URLSearchParams): DealListQuery {
  const keyword = searchParams.get('dlKeyword')?.trim() ?? '';
  const statusParam = searchParams.get('dlStatus');
  const status = DEAL_STATUS_OPTIONS.find((item) => item.value === statusParam)?.value;
  return {
    keyword: keyword === '' ? undefined : keyword,
    status,
    sortBy: 'dealDate',
    sortOrder: 'desc',
    page: parsePositiveInt(searchParams.get('dlPage'), 1),
    pageSize: 20,
  };
}

export interface DealsListTabProps {
  refreshToken: number;
}

export function DealsListTab({ refreshToken }: DealsListTabProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const searchKey = searchParams.toString();
  const query = useMemo(() => readQuery(new URLSearchParams(searchKey)), [searchKey]);
  const [data, setData] = useState<DealListData | null>(null);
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
      .list(query)
      .then((result) => {
        if (!cancelled) {
          setData(result);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof ApiClientError ? error.message : '加载成交单失败，请稍后重试',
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

  const columns: NonNullable<TableProps<DealListItem>['columns']> = [
    {
      title: '成交单名称',
      key: 'name',
      width: 190,
      fixed: 'left',
      render: (_value, record) => <Link to={`/deals/${record.deal.id}`}>{record.deal.name}</Link>,
    },
    { title: '客户', dataIndex: 'customerName', key: 'customerName', width: 150 },
    {
      title: '成交日期',
      key: 'dealDate',
      width: 112,
      render: (_value, record) => formatDateOnly(record.deal.dealDate),
    },
    {
      title: '成交金额（元）',
      key: 'amountCents',
      width: 140,
      align: 'right',
      render: (_value, record) => formatAmount(record.deal.amountCents),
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
      dataIndex: 'outstandingCents',
      key: 'outstandingCents',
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
      title: '成交单状态',
      key: 'status',
      width: 100,
      render: (_value, record) => <DealStatusTag status={record.deal.status} />,
    },
    {
      title: '操作',
      key: 'actions',
      width: 100,
      fixed: 'right',
      render: (_value, record) => (
        <Link to={`/deals/${record.deal.id}`}>
          <span>查看详情</span>
        </Link>
      ),
    },
  ];

  if (loading && data === null) {
    return <LoadingState tip="正在加载成交单" />;
  }
  if (errorMessage !== null) {
    return (
      <ErrorState
        title="无法加载成交单"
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
          placeholder="搜索成交单名称或客户名称"
          value={keywordInput}
          onChange={(event) => setKeywordInput(event.target.value)}
          onSearch={(value) =>
            updateParams({ dlKeyword: value.trim() || undefined, dlPage: undefined })
          }
        />
        <Select
          className="customer-toolbar-select"
          allowClear
          placeholder="成交单状态"
          value={query.status}
          options={DEAL_STATUS_OPTIONS.map((option) => ({ ...option }))}
          onChange={(value) => updateParams({ dlStatus: value, dlPage: undefined })}
        />
      </div>
      <Table<DealListItem>
        rowKey={(record) => record.deal.id}
        loading={loading}
        dataSource={data?.items ?? []}
        columns={columns}
        scroll={{ x: 1290 }}
        pagination={{
          current: data?.page ?? query.page ?? 1,
          pageSize: data?.pageSize ?? 20,
          total: data?.total ?? 0,
          showSizeChanger: false,
          showTotal: (total) => `共 ${total} 张成交单`,
          onChange: (page) => updateParams({ dlPage: page <= 1 ? undefined : String(page) }),
        }}
        locale={{
          emptyText: (
            <EmptyState
              title="暂无成交单"
              description="创建成交单后，将在列表展示回款进度与状态。"
            />
          ),
        }}
      />
    </Card>
  );
}
