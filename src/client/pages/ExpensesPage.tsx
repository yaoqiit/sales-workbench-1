import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Input,
  Select,
  Space,
  Table,
  Tag,
  type TableProps,
} from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type {
  CustomerOption,
  DealOption,
  ExpenseAttributionFilter,
  ExpenseListData,
  ExpenseListQuery,
  ExpenseListItem,
} from '../../shared/api';
import type {
  ExpenseCategory,
  ExpensePayer,
  ExpenseStatus,
  ReimbursementStatus,
} from '../../shared/domain';
import {
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_CATEGORY_OPTIONS,
  EXPENSE_PAYER_LABELS,
  EXPENSE_PAYER_OPTIONS,
  EXPENSE_STATUS_LABELS,
  EXPENSE_STATUS_OPTIONS,
  EXPENSE_STATUS_TAG_COLORS,
  REIMBURSEMENT_STATUS_LABELS,
  REIMBURSEMENT_STATUS_OPTIONS,
  REIMBURSEMENT_STATUS_TAG_COLORS,
} from '../../shared/labels';
import { ApiClientError, customerApi, dealApi, expenseApi } from '../api';
import {
  EmptyState,
  ErrorState,
  ExpenseFormModal,
  LoadingState,
  PageContainer,
} from '../components';
import { formatAmount, formatDateOnly } from '../format';
import './expenses.css';

interface ExpenseFilterDraft {
  keyword: string;
  dateFrom: string;
  dateTo: string;
  category?: ExpenseCategory;
  customerId?: number;
  dealId?: number;
  payer?: ExpensePayer;
  reimbursementStatus?: ReimbursementStatus;
  attribution: ExpenseAttributionFilter;
  status: ExpenseStatus;
}

const DEFAULT_FILTERS: ExpenseFilterDraft = {
  keyword: '',
  dateFrom: '',
  dateTo: '',
  attribution: 'all',
  status: 'active',
};

const ATTRIBUTION_OPTIONS: ReadonlyArray<{ value: ExpenseAttributionFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'attributed', label: '已归属客户' },
  { value: 'unattributed', label: '未归属客户' },
];

function parsePositiveInt(raw: string | null): number | undefined {
  if (raw === null || !/^[1-9]\d*$/.test(raw)) {
    return undefined;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function readInitialFilters(searchParams: URLSearchParams): ExpenseFilterDraft {
  const keyword = searchParams.get('keyword')?.trim() ?? '';
  const dateFrom = searchParams.get('dateFrom') ?? '';
  const dateTo = searchParams.get('dateTo') ?? '';
  const category = EXPENSE_CATEGORY_OPTIONS.find(
    (option) => option.value === searchParams.get('category'),
  )?.value;
  const payer = EXPENSE_PAYER_OPTIONS.find(
    (option) => option.value === searchParams.get('payer'),
  )?.value;
  const reimbursementStatus = REIMBURSEMENT_STATUS_OPTIONS.find(
    (option) => option.value === searchParams.get('reimbursementStatus'),
  )?.value;
  const attribution = ATTRIBUTION_OPTIONS.find(
    (option) => option.value === searchParams.get('attribution'),
  )?.value;
  const status: ExpenseStatus = searchParams.get('status') === 'voided' ? 'voided' : 'active';
  return {
    keyword,
    dateFrom,
    dateTo,
    category,
    customerId: parsePositiveInt(searchParams.get('customerId')),
    dealId: parsePositiveInt(searchParams.get('dealId')),
    payer,
    reimbursementStatus,
    attribution: attribution ?? 'all',
    status,
  };
}

interface ExpenseModalState {
  open: boolean;
  expense: ExpenseListItem | null;
}

const CLOSED_EXPENSE_MODAL: ExpenseModalState = { open: false, expense: null };

export function ExpensesPage() {
  const { message, modal } = AntdApp.useApp();
  const [searchParams] = useSearchParams();
  const initialFilters = useMemo(() => readInitialFilters(searchParams), [searchParams]);
  const [draft, setDraft] = useState<ExpenseFilterDraft>(initialFilters);
  const [applied, setApplied] = useState<ExpenseFilterDraft>(initialFilters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [data, setData] = useState<ExpenseListData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [deals, setDeals] = useState<DealOption[]>([]);
  const [expenseModal, setExpenseModal] = useState<ExpenseModalState>(CLOSED_EXPENSE_MODAL);

  const reload = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([customerApi.options(), dealApi.options()])
      .then(([customerList, dealList]) => {
        if (!cancelled) {
          setCustomers(customerList);
          setDeals(dealList);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const query = useMemo<ExpenseListQuery>(
    () => ({
      keyword: applied.keyword.trim() === '' ? undefined : applied.keyword.trim(),
      dateFrom: applied.dateFrom === '' ? undefined : applied.dateFrom,
      dateTo: applied.dateTo === '' ? undefined : applied.dateTo,
      category: applied.category,
      customerId: applied.customerId,
      dealId: applied.dealId,
      payer: applied.payer,
      reimbursementStatus: applied.reimbursementStatus,
      attribution: applied.attribution === 'all' ? undefined : applied.attribution,
      status: applied.status,
      sortBy: 'expenseDate',
      sortOrder: 'desc',
      page,
      pageSize,
    }),
    [applied, page, pageSize],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    expenseApi
      .list(query)
      .then((result) => {
        if (!cancelled) {
          setData(result);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof ApiClientError ? error.message : '加载费用列表失败，请稍后重试',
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

  const updateDraft = (patch: Partial<ExpenseFilterDraft>) => {
    setDraft((previous) => ({ ...previous, ...patch }));
  };

  const handleCustomerFilterChange = (customerId: number | undefined) => {
    setDraft((previous) => {
      if (customerId === undefined) {
        return { ...previous, customerId: undefined };
      }
      const currentDeal = deals.find((item) => item.id === previous.dealId);
      return {
        ...previous,
        customerId,
        dealId:
          currentDeal !== undefined && currentDeal.customerId === customerId
            ? previous.dealId
            : undefined,
      };
    });
  };

  const handleSearch = () => {
    if (draft.dateFrom !== '' && draft.dateTo !== '' && draft.dateFrom > draft.dateTo) {
      message.error('结束日期不能早于开始日期');
      return;
    }
    setApplied(draft);
    setPage(1);
  };

  const handleReset = () => {
    setDraft(DEFAULT_FILTERS);
    setApplied(DEFAULT_FILTERS);
    setPage(1);
  };

  const openCreateExpense = () => {
    setExpenseModal({ open: true, expense: null });
  };

  const openEditExpense = (expense: ExpenseListItem) => {
    setExpenseModal({ open: true, expense });
  };

  const closeExpenseModal = () => {
    setExpenseModal(CLOSED_EXPENSE_MODAL);
  };

  const handleExpenseSaved = () => {
    setExpenseModal(CLOSED_EXPENSE_MODAL);
    reload();
  };

  const handleVoidExpense = (expense: ExpenseListItem) => {
    modal.confirm({
      title: '确认作废该笔费用？',
      content: `作废后该笔费用（${formatAmount(expense.amountCents)} 元）不再计入费用总额、待报销金额与净贡献，记录保留在“已作废”中，可后续恢复。`,
      okText: '确认作废',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await expenseApi.void(expense.id);
          message.success('费用记录已作废');
          reload();
        } catch (error) {
          message.error(
            error instanceof ApiClientError ? error.message : '作废费用失败，请稍后重试',
          );
        }
      },
    });
  };

  const handleRestoreExpense = (expense: ExpenseListItem) => {
    modal.confirm({
      title: '确认恢复该笔费用？',
      content: '恢复后该笔费用将重新计入费用总额、待报销金额与净贡献。',
      okText: '确认恢复',
      cancelText: '取消',
      onOk: async () => {
        try {
          await expenseApi.restore(expense.id);
          message.success('费用记录已恢复');
          reload();
        } catch (error) {
          message.error(
            error instanceof ApiClientError ? error.message : '恢复费用失败，请稍后重试',
          );
        }
      },
    });
  };

  const columns: NonNullable<TableProps<ExpenseListItem>['columns']> = [
    {
      title: '费用日期',
      dataIndex: 'expenseDate',
      key: 'expenseDate',
      width: 110,
      render: (value: string) => formatDateOnly(value),
    },
    {
      title: '类别',
      dataIndex: 'category',
      key: 'category',
      width: 100,
      render: (value: ExpenseCategory) => <Tag>{EXPENSE_CATEGORY_LABELS[value]}</Tag>,
    },
    {
      title: '费用说明',
      dataIndex: 'description',
      key: 'description',
      render: (value: string, record) => (
        <div className="expense-desc-cell">
          <div className="expense-desc-main">{value}</div>
          {record.merchant !== '' && (
            <div className="expense-desc-sub">商家/收款方：{record.merchant}</div>
          )}
          {record.remark !== '' && (
            <div className="expense-desc-sub">备注：{record.remark}</div>
          )}
        </div>
      ),
    },
    {
      title: '金额（元）',
      dataIndex: 'amountCents',
      key: 'amountCents',
      width: 120,
      align: 'right',
      render: (value: number) => <span className="expense-amount">{formatAmount(value)}</span>,
    },
    {
      title: '关联客户',
      dataIndex: 'customerName',
      key: 'customerName',
      width: 190,
      render: (value: string | null, record) =>
        value === null || record.customerId === null ? (
          '—'
        ) : (
          <Link to={`/customers/${record.customerId}`}>{value}</Link>
        ),
    },
    {
      title: '关联成交单',
      dataIndex: 'dealName',
      key: 'dealName',
      width: 190,
      render: (value: string | null, record) =>
        value === null || record.dealId === null ? (
          '—'
        ) : (
          <Link to={`/deals/${record.dealId}`}>{value}</Link>
        ),
    },
    {
      title: '支付方',
      dataIndex: 'payer',
      key: 'payer',
      width: 100,
      render: (value: ExpensePayer) => EXPENSE_PAYER_LABELS[value],
    },
    {
      title: '报销状态',
      dataIndex: 'reimbursementStatus',
      key: 'reimbursementStatus',
      width: 100,
      render: (value: ReimbursementStatus) => (
        <Tag color={REIMBURSEMENT_STATUS_TAG_COLORS[value]}>
          {REIMBURSEMENT_STATUS_LABELS[value]}
        </Tag>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 86,
      render: (value: ExpenseStatus) => (
        <Tag color={EXPENSE_STATUS_TAG_COLORS[value]}>{EXPENSE_STATUS_LABELS[value]}</Tag>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 120,
      render: (_value, record) =>
        record.status === 'active' ? (
          <Space size="small">
            <Button type="link" size="small" onClick={() => openEditExpense(record)}>
              编辑
            </Button>
            <Button type="link" size="small" danger onClick={() => handleVoidExpense(record)}>
              作废
            </Button>
          </Space>
        ) : (
          <Button type="link" size="small" onClick={() => handleRestoreExpense(record)}>
            恢复
          </Button>
        ),
    },
  ];

  const customerFilterOptions = customers.map((item) => ({ value: item.id, label: item.name }));
  const dealFilterOptions = deals
    .filter((item) => draft.customerId === undefined || item.customerId === draft.customerId)
    .map((item) => ({
      value: item.id,
      label:
        draft.customerId === undefined ? `${item.name}（${item.customerName}）` : item.name,
    }));

  const header = (
    <div className="ui-page-header">
      <div className="ui-page-heading">
        <h1 className="ui-page-title">费用</h1>
        <p className="ui-page-desc">
          记录每一笔销售花费，按客户、成交单和类别归集，自动汇总待报销金额。
        </p>
      </div>
      <div className="ui-actions">
        <Button type="primary" onClick={openCreateExpense}>
          新增费用
        </Button>
      </div>
    </div>
  );

  if (loading && data === null && errorMessage === null) {
    return (
      <PageContainer>
        {header}
        <LoadingState tip="正在加载费用记录" />
      </PageContainer>
    );
  }

  if (errorMessage !== null && data === null) {
    return (
      <PageContainer>
        {header}
        <ErrorState title="无法加载费用记录" message={errorMessage} onRetry={reload} />
      </PageContainer>
    );
  }

  const summary = data?.summary ?? {
    totalCents: 0,
    attributedCents: 0,
    unattributedCents: 0,
    pendingReimbursementCents: 0,
    totalCount: 0,
  };

  return (
    <PageContainer>
      {header}

      {errorMessage !== null && (
        <Alert
          type="error"
          showIcon
          role="alert"
          className="expense-alert"
          title={errorMessage}
          action={
            <Button size="small" onClick={reload}>
              重试
            </Button>
          }
        />
      )}

      <Card className="ui-card expense-filter-card">
        <div className="expense-filter-grid">
          <label className="expense-filter-field expense-filter-field--wide">
            <span className="expense-filter-label">关键词</span>
            <Input
              value={draft.keyword}
              allowClear
              placeholder="搜索费用说明、商家、备注、客户或成交单"
              onChange={(event) => updateDraft({ keyword: event.target.value })}
              onPressEnter={handleSearch}
            />
          </label>
          <label className="expense-filter-field">
            <span className="expense-filter-label">开始日期</span>
            <Input
              type="date"
              value={draft.dateFrom}
              max={draft.dateTo === '' ? undefined : draft.dateTo}
              onChange={(event) => updateDraft({ dateFrom: event.target.value })}
            />
          </label>
          <label className="expense-filter-field">
            <span className="expense-filter-label">结束日期</span>
            <Input
              type="date"
              value={draft.dateTo}
              min={draft.dateFrom === '' ? undefined : draft.dateFrom}
              onChange={(event) => updateDraft({ dateTo: event.target.value })}
            />
          </label>
          <label className="expense-filter-field">
            <span className="expense-filter-label">费用类别</span>
            <Select
              allowClear
              value={draft.category}
              placeholder="全部类别"
              options={EXPENSE_CATEGORY_OPTIONS.map((option) => ({ ...option }))}
              onChange={(value) => updateDraft({ category: value })}
            />
          </label>
          <label className="expense-filter-field">
            <span className="expense-filter-label">关联客户</span>
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              value={draft.customerId}
              placeholder="全部客户"
              options={customerFilterOptions}
              onChange={(value) => handleCustomerFilterChange(value)}
            />
          </label>
          <label className="expense-filter-field">
            <span className="expense-filter-label">关联成交单</span>
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              value={draft.dealId}
              placeholder="全部成交单"
              options={dealFilterOptions}
              onChange={(value) => updateDraft({ dealId: value })}
            />
          </label>
          <label className="expense-filter-field">
            <span className="expense-filter-label">支付方</span>
            <Select
              allowClear
              value={draft.payer}
              placeholder="全部支付方"
              options={EXPENSE_PAYER_OPTIONS.map((option) => ({ ...option }))}
              onChange={(value) => updateDraft({ payer: value })}
            />
          </label>
          <label className="expense-filter-field">
            <span className="expense-filter-label">报销状态</span>
            <Select
              allowClear
              value={draft.reimbursementStatus}
              placeholder="全部报销状态"
              options={REIMBURSEMENT_STATUS_OPTIONS.map((option) => ({ ...option }))}
              onChange={(value) => updateDraft({ reimbursementStatus: value })}
            />
          </label>
          <label className="expense-filter-field">
            <span className="expense-filter-label">归属类型</span>
            <Select
              value={draft.attribution}
              options={ATTRIBUTION_OPTIONS.map((option) => ({ ...option }))}
              onChange={(value) => updateDraft({ attribution: value })}
            />
          </label>
          <label className="expense-filter-field">
            <span className="expense-filter-label">状态</span>
            <Select
              value={draft.status}
              options={EXPENSE_STATUS_OPTIONS.map((option) => ({ ...option }))}
              onChange={(value) => updateDraft({ status: value })}
            />
          </label>
        </div>
        <div className="expense-filter-actions">
          <Button type="primary" onClick={handleSearch}>
            查询
          </Button>
          <Button onClick={handleReset}>重置</Button>
        </div>
      </Card>

      <div className="expense-summary-grid" aria-label="费用汇总">
        <div className="expense-summary-card">
          <div className="expense-summary-label">费用总额（元）</div>
          <div className="expense-summary-value">{formatAmount(summary.totalCents)}</div>
          <div className="expense-summary-hint">
            当前筛选下的生效费用，共 {summary.totalCount} 条；不含已作废记录
          </div>
        </div>
        <div className="expense-summary-card">
          <div className="expense-summary-label">已归属客户（元）</div>
          <div className="expense-summary-value">{formatAmount(summary.attributedCents)}</div>
          <div className="expense-summary-hint">已关联客户（含仅关联到成交单）的生效费用</div>
        </div>
        <div className="expense-summary-card">
          <div className="expense-summary-label">未归属客户（元）</div>
          <div className="expense-summary-value">{formatAmount(summary.unattributedCents)}</div>
          <div className="expense-summary-hint">未关联客户的公共费用</div>
        </div>
        <div className="expense-summary-card">
          <div className="expense-summary-label">待报销金额（元）</div>
          <div className="expense-summary-value">
            {formatAmount(summary.pendingReimbursementCents)}
          </div>
          <div className="expense-summary-hint">支付方为个人垫付且报销状态为待报销</div>
        </div>
      </div>

      <Card className="ui-card expense-table-card">
        <Table<ExpenseListItem>
          rowKey="id"
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={data?.items ?? []}
          scroll={{ x: 1360 }}
          locale={{
            emptyText: (
              <EmptyState
                title="暂无费用记录"
                description="当前筛选条件下没有费用记录，可调整筛选或点击右上角“新增费用”。"
              />
            ),
          }}
          pagination={{
            current: page,
            pageSize,
            total: data?.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50, 100],
            showTotal: (total) => `共 ${total} 条`,
            onChange: (nextPage, nextPageSize) => {
              if (nextPageSize !== pageSize) {
                setPageSize(nextPageSize);
                setPage(1);
              } else {
                setPage(nextPage);
              }
            },
          }}
        />
      </Card>

      <ExpenseFormModal
        open={expenseModal.open}
        expense={expenseModal.expense}
        onClose={closeExpenseModal}
        onSaved={handleExpenseSaved}
      />
    </PageContainer>
  );
}
