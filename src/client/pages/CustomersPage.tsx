import {
  App as AntdApp,
  Button,
  Card,
  Input,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  type TableProps,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type {
  CustomerListData,
  CustomerListItem,
  CustomerListQuery,
  CustomerListSortField,
  CustomerListSortOrder,
} from '../../shared/api';
import type {
  Customer,
  CustomerIntention,
  CustomerSource,
  CustomerStage,
  CustomerType,
  Tag as TagType,
} from '../../shared/domain';
import {
  CUSTOMER_INTENTION_LABELS,
  CUSTOMER_INTENTION_OPTIONS,
  CUSTOMER_SOURCE_LABELS,
  CUSTOMER_SOURCE_OPTIONS,
  CUSTOMER_STAGE_LABELS,
  CUSTOMER_STAGE_OPTIONS,
  CUSTOMER_STAGE_TAG_COLORS,
  CUSTOMER_TYPE_LABELS,
} from '../../shared/labels';
import { ApiClientError, customerApi, tagApi } from '../api';
import {
  CustomerFormModal,
  EmptyState,
  ErrorState,
  LoadingState,
  PageContainer,
} from '../components';
import { formatDateOnly, formatDateTime } from '../format';

const PAGE_SIZE_DEFAULT = 20;
const EMPTY_TAGS: readonly TagType[] = [];

const SORT_OPTIONS = [
  { value: 'updatedAt:desc', label: '最近更新（新→旧）' },
  { value: 'lastFollowUpAt:desc', label: '最近跟进时间（新→旧）' },
  { value: 'nextFollowUpDate:asc', label: '下次跟进时间（早→晚）' },
  { value: 'createdAt:desc', label: '创建时间（新→旧）' },
] as const;

type SortOptionValue = (typeof SORT_OPTIONS)[number]['value'];

const STAGE_TAG_COLORS = CUSTOMER_STAGE_TAG_COLORS;

function parseSort(searchParams: URLSearchParams): {
  value: SortOptionValue;
  sortBy: CustomerListSortField;
  sortOrder: CustomerListSortOrder;
} {
  const sortByParam = searchParams.get('sortBy');
  const sortOrderParam = searchParams.get('sortOrder');
  const candidate = `${sortByParam ?? ''}:${sortOrderParam ?? ''}`;
  const matched = SORT_OPTIONS.find((option) => option.value === candidate);
  if (matched !== undefined) {
    const [sortBy, sortOrder] = matched.value.split(':') as [
      CustomerListSortField,
      CustomerListSortOrder,
    ];
    return { value: matched.value, sortBy, sortOrder };
  }
  return { value: 'updatedAt:desc', sortBy: 'updatedAt', sortOrder: 'desc' };
}

function parsePositiveInt(value: string | null, fallback: number, max?: number): number {
  if (value === null || !/^\d+$/.test(value)) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || (max !== undefined && parsed > max)) {
    return fallback;
  }
  return parsed;
}

function readListQuery(searchParams: URLSearchParams): CustomerListQuery {
  const sort = parseSort(searchParams);
  const keyword = searchParams.get('keyword')?.trim() ?? '';
  const stageParam = searchParams.get('stage');
  const stage = CUSTOMER_STAGE_OPTIONS.find((option) => option.value === stageParam)?.value;
  const intentionParam = searchParams.get('intention');
  const intention = CUSTOMER_INTENTION_OPTIONS.find(
    (option) => option.value === intentionParam,
  )?.value;
  const sourceParam = searchParams.get('source');
  const source = CUSTOMER_SOURCE_OPTIONS.find((option) => option.value === sourceParam)?.value;
  const tagIdParam = searchParams.get('tagId');
  const tagId =
    tagIdParam !== null && /^[1-9]\d*$/.test(tagIdParam) ? Number(tagIdParam) : undefined;
  const archivedParam = searchParams.get('archived');
  const archived = archivedParam === 'true' || archivedParam === '1';
  const page = parsePositiveInt(searchParams.get('page'), 1);
  const pageSize = parsePositiveInt(searchParams.get('pageSize'), PAGE_SIZE_DEFAULT, 100);
  return {
    keyword: keyword === '' ? undefined : keyword,
    stage,
    intention,
    source,
    tagId,
    archived: archived ? true : undefined,
    sortBy: sort.sortBy,
    sortOrder: sort.sortOrder,
    page,
    pageSize,
  };
}

export function CustomersPage() {
  const { message, modal } = AntdApp.useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchParamsKey = searchParams.toString();
  const query = useMemo(
    () => readListQuery(new URLSearchParams(searchParamsKey)),
    [searchParamsKey],
  );
  const archivedView = query.archived === true;
  const sort = useMemo(() => parseSort(new URLSearchParams(searchParamsKey)), [searchParamsKey]);

  const [data, setData] = useState<CustomerListData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [tags, setTags] = useState<TagType[]>([]);
  const [keywordInput, setKeywordInput] = useState(query.keyword ?? '');
  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerListItem | null>(null);

  const reload = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  const loadTags = useCallback(() => {
    tagApi
      .list()
      .then((list) => setTags(list))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadTags();
  }, [loadTags]);

  useEffect(() => {
    setKeywordInput(query.keyword ?? '');
  }, [query.keyword]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    customerApi
      .list(query)
      .then((result) => {
        if (!cancelled) {
          setData(result);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof ApiClientError ? error.message : '加载客户列表失败，请稍后重试',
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
  }, [query, reloadKey]);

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

  const handleSearch = (value: string) => {
    const keyword = value.trim();
    updateParams({ keyword: keyword === '' ? undefined : keyword, page: undefined });
  };

  const handleKeywordChange = (value: string) => {
    setKeywordInput(value);
    if (value === '') {
      updateParams({ keyword: undefined, page: undefined });
    }
  };

  const handleFilterChange = (key: string) => (value: string | number | undefined) => {
    updateParams({
      [key]: value === undefined || value === '' ? undefined : String(value),
      page: undefined,
    });
  };

  const handleSortChange = (value: SortOptionValue) => {
    const [sortBy, sortOrder] = value.split(':');
    updateParams({ sortBy, sortOrder, page: undefined });
  };

  const handleViewChange = (value: string | number) => {
    const nextArchived = value === 'archived';
    updateParams({ archived: nextArchived ? 'true' : undefined, page: undefined });
  };

  const handleResetFilters = () => {
    updateParams({
      keyword: undefined,
      stage: undefined,
      intention: undefined,
      source: undefined,
      tagId: undefined,
      page: undefined,
    });
  };

  const openCreate = () => {
    setEditingCustomer(null);
    setFormOpen(true);
  };

  const openEdit = (customer: CustomerListItem) => {
    setEditingCustomer(customer);
    setFormOpen(true);
  };

  const handleSaved = (_customer: Customer) => {
    setFormOpen(false);
    setEditingCustomer(null);
    reload();
    loadTags();
  };

  const handleArchive = (customer: CustomerListItem) => {
    modal.confirm({
      title: '确认归档该客户？',
      content:
        '归档后该客户将不在默认列表、搜索和统计中显示，可在“已归档”视图中恢复；仅当客户不存在生效成交单和生效关联费用时才能归档。',
      okText: '确认归档',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await customerApi.archive(customer.id);
          message.success('客户已归档');
          reload();
        } catch (error) {
          message.error(error instanceof ApiClientError ? error.message : '归档失败，请稍后重试');
        }
      },
    });
  };

  const handleRestore = (customer: CustomerListItem) => {
    modal.confirm({
      title: '确认恢复该客户？',
      content: '恢复后该客户将重新出现在客户列表中，并恢复可编辑状态。',
      okText: '确认恢复',
      cancelText: '取消',
      onOk: async () => {
        try {
          await customerApi.restore(customer.id);
          message.success('客户已恢复');
          reload();
        } catch (error) {
          message.error(error instanceof ApiClientError ? error.message : '恢复失败，请稍后重试');
        }
      },
    });
  };

  const hasFilters =
    (query.keyword ?? '') !== '' ||
    query.stage !== undefined ||
    query.intention !== undefined ||
    query.source !== undefined ||
    query.tagId !== undefined;

  const columns: TableProps<CustomerListItem>['columns'] = [
    {
      title: '客户名称',
      dataIndex: 'name',
      key: 'name',
      fixed: 'left',
      width: 190,
      render: (_value, record) => <Link to={`/customers/${record.id}`}>{record.name}</Link>,
    },
    {
      title: '类型',
      dataIndex: 'type',
      key: 'type',
      width: 76,
      render: (value: CustomerType) => CUSTOMER_TYPE_LABELS[value],
    },
    {
      title: '阶段',
      dataIndex: 'stage',
      key: 'stage',
      width: 96,
      render: (value: CustomerStage) => (
        <Tag color={STAGE_TAG_COLORS[value]}>{CUSTOMER_STAGE_LABELS[value]}</Tag>
      ),
    },
    {
      title: '意向等级',
      dataIndex: 'intention',
      key: 'intention',
      width: 92,
      render: (value: CustomerIntention) => CUSTOMER_INTENTION_LABELS[value],
    },
    {
      title: '来源',
      dataIndex: 'source',
      key: 'source',
      width: 100,
      render: (value: CustomerSource) => CUSTOMER_SOURCE_LABELS[value],
    },
    {
      title: '标签',
      dataIndex: 'tags',
      key: 'tags',
      width: 170,
      render: (value: TagType[]) =>
        value.length === 0 ? (
          '—'
        ) : (
          <Space size={[4, 4]} wrap>
            {value.map((tag) => (
              <Tag key={tag.id}>{tag.name}</Tag>
            ))}
          </Space>
        ),
    },
    {
      title: '最后跟进时间',
      dataIndex: 'lastFollowUpAt',
      key: 'lastFollowUpAt',
      width: 160,
      render: (value: string | null) => formatDateTime(value),
    },
    {
      title: '下次跟进时间',
      dataIndex: 'nextFollowUpDate',
      key: 'nextFollowUpDate',
      width: 130,
      render: (value: string | null) => formatDateOnly(value),
    },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: archivedView ? 150 : 200,
      render: (_value, record) => (
        <Space size="small" wrap>
          <Link to={`/customers/${record.id}`}>
            <Button type="link" size="small">
              查看
            </Button>
          </Link>
          {archivedView ? (
            <Button type="link" size="small" onClick={() => handleRestore(record)}>
              恢复
            </Button>
          ) : (
            <>
              <Button type="link" size="small" onClick={() => openEdit(record)}>
                编辑
              </Button>
              <Button type="link" size="small" danger onClick={() => handleArchive(record)}>
                归档
              </Button>
            </>
          )}
        </Space>
      ),
    },
  ];

  const emptyView = archivedView ? (
    <EmptyState title="暂无已归档客户" description="归档后的客户会显示在这里，可随时查看并恢复。" />
  ) : hasFilters ? (
    <EmptyState
      title="未找到匹配的客户"
      description="可调整关键词或筛选条件后重试。"
      action={<Button onClick={handleResetFilters}>重置筛选</Button>}
    />
  ) : (
    <EmptyState
      title="暂无客户"
      description="新建第一个客户后即可开始跟进。"
      action={
        <Button type="primary" onClick={openCreate}>
          新建客户
        </Button>
      }
    />
  );

  return (
    <PageContainer>
      <div className="ui-page-header">
        <div className="ui-page-heading">
          <h1 className="ui-page-title">客户</h1>
          <p className="ui-page-desc">管理客户资料、联系人、阶段与标签。</p>
        </div>
        <div className="ui-actions">
          <Segmented
            aria-label="客户视图切换"
            options={[
              { label: '当前客户', value: 'active' },
              { label: '已归档', value: 'archived' },
            ]}
            value={archivedView ? 'archived' : 'active'}
            onChange={handleViewChange}
          />
          {!archivedView && (
            <Button type="primary" onClick={openCreate}>
              新建客户
            </Button>
          )}
        </div>
      </div>

      <Card className="ui-card">
        <div className="customer-toolbar">
          <Input.Search
            aria-label="搜索客户"
            className="customer-toolbar-search"
            placeholder="搜索客户名称、联系人姓名、手机号或微信号"
            allowClear
            value={keywordInput}
            onChange={(event) => handleKeywordChange(event.target.value)}
            onSearch={handleSearch}
          />
          <Select
            aria-label="筛选客户阶段"
            className="customer-toolbar-select"
            placeholder="客户阶段"
            allowClear
            value={query.stage}
            options={CUSTOMER_STAGE_OPTIONS.map((option) => ({ ...option }))}
            onChange={handleFilterChange('stage')}
          />
          <Select
            aria-label="筛选意向等级"
            className="customer-toolbar-select"
            placeholder="意向等级"
            allowClear
            value={query.intention}
            options={CUSTOMER_INTENTION_OPTIONS.map((option) => ({ ...option }))}
            onChange={handleFilterChange('intention')}
          />
          <Select
            aria-label="筛选客户来源"
            className="customer-toolbar-select"
            placeholder="客户来源"
            allowClear
            value={query.source}
            options={CUSTOMER_SOURCE_OPTIONS.map((option) => ({ ...option }))}
            onChange={handleFilterChange('source')}
          />
          <Select
            aria-label="筛选标签"
            className="customer-toolbar-select"
            placeholder="标签"
            allowClear
            value={query.tagId}
            options={tags.map((tag) => ({ value: tag.id, label: tag.name }))}
            onChange={handleFilterChange('tagId')}
          />
          <Select
            aria-label="排序方式"
            className="customer-toolbar-sort"
            value={sort.value}
            options={SORT_OPTIONS.map((option) => ({ ...option }))}
            onChange={handleSortChange}
          />
          <Button onClick={handleResetFilters}>重置筛选</Button>
        </div>

        {errorMessage !== null ? (
          <ErrorState message={errorMessage} onRetry={reload} />
        ) : data === null ? (
          <LoadingState tip="正在加载客户列表" />
        ) : data.items.length === 0 ? (
          emptyView
        ) : (
          <div className="ui-table-scroll">
            <Table<CustomerListItem>
              rowKey="id"
              columns={columns}
              dataSource={data.items}
              loading={loading}
              scroll={{ x: 1120 }}
              pagination={{
                current: data.page,
                pageSize: data.pageSize,
                total: data.total,
                showSizeChanger: true,
                pageSizeOptions: [10, 20, 50],
                showTotal: (total) => `共 ${total} 条`,
                onChange: (nextPage, nextPageSize) => {
                  if (nextPageSize !== data.pageSize) {
                    updateParams({
                      pageSize:
                        nextPageSize === PAGE_SIZE_DEFAULT ? undefined : String(nextPageSize),
                      page: undefined,
                    });
                  } else {
                    updateParams({ page: nextPage === 1 ? undefined : String(nextPage) });
                  }
                },
              }}
            />
          </div>
        )}
      </Card>

      <CustomerFormModal
        open={formOpen}
        customer={editingCustomer}
        initialTags={editingCustomer?.tags ?? EMPTY_TAGS}
        onClose={() => {
          setFormOpen(false);
          setEditingCustomer(null);
        }}
        onSaved={handleSaved}
      />
    </PageContainer>
  );
}
