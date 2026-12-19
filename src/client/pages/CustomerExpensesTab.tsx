import { Alert, Button, Card, Space, Table, Tag, type TableProps } from 'antd';
import { Link } from 'react-router-dom';
import type { ExpenseListItem } from '../../shared/api';
import type {
  ExpenseCategory,
  ExpensePayer,
  ReimbursementStatus,
} from '../../shared/domain';
import {
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_PAYER_LABELS,
  REIMBURSEMENT_STATUS_LABELS,
  REIMBURSEMENT_STATUS_TAG_COLORS,
} from '../../shared/labels';
import { EmptyState, ErrorState, LoadingState } from '../components';
import { formatAmount, formatDateOnly } from '../format';
import './expenses.css';

export interface CustomerExpensesTabProps {
  customerId: number;
  expenses: ExpenseListItem[] | null;
  loading: boolean;
  errorMessage: string | null;
  archived: boolean;
  onRetry(): void;
  onCreate(): void;
  onEdit(expense: ExpenseListItem): void;
  onVoid(expense: ExpenseListItem): void;
}

export function CustomerExpensesTab({
  customerId,
  expenses,
  loading,
  errorMessage,
  archived,
  onRetry,
  onCreate,
  onEdit,
  onVoid,
}: CustomerExpensesTabProps) {
  const items = expenses ?? [];
  const totalCents = items.reduce((sum, item) => sum + item.amountCents, 0);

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
  ];

  if (!archived) {
    columns.push({
      title: '操作',
      key: 'actions',
      width: 120,
      render: (_value, record) => (
        <Space size="small">
          <Button type="link" size="small" onClick={() => onEdit(record)}>
            编辑
          </Button>
          <Button type="link" size="small" danger onClick={() => onVoid(record)}>
            作废
          </Button>
        </Space>
      ),
    });
  }

  return (
    <Card
      className="ui-card"
      title={`费用记录（${items.length}）`}
      extra={
        <Space wrap>
          <Link to={`/expenses?customerId=${customerId}`}>查看全部费用</Link>
          <Button type="primary" onClick={onCreate} disabled={archived}>
            记费用
          </Button>
        </Space>
      }
    >
      {errorMessage !== null && expenses !== null && (
        <Alert
          type="error"
          showIcon
          role="alert"
          className="expense-alert"
          title={errorMessage}
          action={
            <Button size="small" onClick={onRetry}>
              重试
            </Button>
          }
        />
      )}
      {loading && expenses === null ? (
        <LoadingState tip="正在加载费用记录" />
      ) : errorMessage !== null && expenses === null ? (
        <ErrorState title="无法加载费用记录" message={errorMessage} onRetry={onRetry} />
      ) : (
        <>
          <p className="customer-footnote-text">
            当前展示该客户及其成交单关联的生效费用，合计 {formatAmount(totalCents)} 元；已作废费用与全部历史记录请前往“查看全部费用”。
          </p>
          <Table<ExpenseListItem>
            rowKey="id"
            size="small"
            pagination={false}
            loading={loading}
            dataSource={items}
            columns={columns}
            scroll={{ x: 1040 }}
            locale={{
              emptyText: (
                <EmptyState
                  title="暂无费用记录"
                  description="点击右上角“记费用”，记录该客户的招待、差旅、礼品或推广费用。"
                />
              ),
            }}
          />
        </>
      )}
    </Card>
  );
}
