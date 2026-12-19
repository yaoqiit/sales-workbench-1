import { Button, Space, Table, Tag, type TableProps } from 'antd';
import { Link } from 'react-router-dom';
import type { PlanState } from '../../shared/calculations';
import type { PaymentListItem } from '../../shared/api';
import type {
  DealStatus,
  PaymentRecordStatus,
  PaymentStatus,
  PlanStatus,
} from '../../shared/domain';
import {
  DEAL_STATUS_LABELS,
  DEAL_STATUS_TAG_COLORS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_RECORD_STATUS_LABELS,
  PAYMENT_RECORD_STATUS_TAG_COLORS,
  PAYMENT_STATUS_LABELS,
  PAYMENT_STATUS_TAG_COLORS,
  PLAN_STATUS_LABELS,
} from '../../shared/labels';
import { formatAllocationSummaryText, formatAmount, formatDateOnly } from '../format';

export function PaymentStatusTag({ status }: { status: PaymentStatus }) {
  return <Tag color={PAYMENT_STATUS_TAG_COLORS[status]}>{PAYMENT_STATUS_LABELS[status]}</Tag>;
}

export function PlanStatusTag({ status }: { status: PlanStatus }) {
  return <Tag color={PAYMENT_STATUS_TAG_COLORS[status]}>{PLAN_STATUS_LABELS[status]}</Tag>;
}

export function DealStatusTag({ status }: { status: DealStatus }) {
  return <Tag color={DEAL_STATUS_TAG_COLORS[status]}>{DEAL_STATUS_LABELS[status]}</Tag>;
}

export function PaymentRecordStatusTag({ status }: { status: PaymentRecordStatus }) {
  return (
    <Tag color={PAYMENT_RECORD_STATUS_TAG_COLORS[status]}>
      {PAYMENT_RECORD_STATUS_LABELS[status]}
    </Tag>
  );
}

const PLAN_COLUMNS: NonNullable<TableProps<PlanState>['columns']> = [
  {
    title: '期次',
    key: 'index',
    width: 80,
    render: (_value, record) => `第 ${record.index} 期`,
  },
  {
    title: '计划名称',
    dataIndex: 'displayName',
    key: 'displayName',
    width: 140,
  },
  {
    title: '计划金额（元）',
    dataIndex: 'amountCents',
    key: 'amountCents',
    width: 130,
    align: 'right',
    render: (value: number) => formatAmount(value),
  },
  {
    title: '到期日',
    dataIndex: 'dueDate',
    key: 'dueDate',
    width: 120,
    render: (value: string) => formatDateOnly(value),
  },
  {
    title: '已冲抵金额（元）',
    dataIndex: 'allocatedCents',
    key: 'allocatedCents',
    width: 140,
    align: 'right',
    render: (value: number) => formatAmount(value),
  },
  {
    title: '未收金额（元）',
    dataIndex: 'outstandingCents',
    key: 'outstandingCents',
    width: 130,
    align: 'right',
    render: (value: number) => formatAmount(value),
  },
  {
    title: '计划状态',
    key: 'status',
    width: 150,
    render: (_value, record) => (
      <Space size={4} wrap>
        <PlanStatusTag status={record.status} />
        {record.status === 'overdue' && <span>逾期 {record.overdueDays} 天</span>}
      </Space>
    ),
  },
];

export function PaymentPlanTable({ plans }: { plans: readonly PlanState[] }) {
  return (
    <div className="ui-table-scroll">
      <Table<PlanState>
        rowKey="planId"
        size="small"
        pagination={false}
        dataSource={[...plans]}
        columns={PLAN_COLUMNS}
        scroll={{ x: 890 }}
      />
    </div>
  );
}

export interface PaymentRecordsTableProps {
  payments: readonly PaymentListItem[];
  variant?: 'deal' | 'global';
  loading?: boolean;
  pagination?: TableProps<PaymentListItem>['pagination'];
  onChange?: TableProps<PaymentListItem>['onChange'];
  onView?(payment: PaymentListItem): void;
  onEdit?(payment: PaymentListItem): void;
  onVoid?(payment: PaymentListItem): void;
  onRestore?(payment: PaymentListItem): void;
}

export function PaymentRecordsTable({
  payments,
  variant = 'deal',
  loading = false,
  pagination = false,
  onChange,
  onView,
  onEdit,
  onVoid,
  onRestore,
}: PaymentRecordsTableProps) {
  const columns: NonNullable<TableProps<PaymentListItem>['columns']> = [
    {
      title: '回款日期',
      dataIndex: 'paymentDate',
      key: 'paymentDate',
      width: 118,
      render: (value: string) => formatDateOnly(value),
    },
    ...(variant === 'global'
      ? [
          {
            title: '客户',
            dataIndex: 'customerName',
            key: 'customerName',
            width: 150,
          },
          {
            title: '成交单',
            dataIndex: 'dealName',
            key: 'dealName',
            width: 180,
            render: (value: string, record: PaymentListItem) => (
              <Link to={`/deals/${record.dealId}`}>{value}</Link>
            ),
          },
        ]
      : []),
    {
      title: '回款金额（元）',
      dataIndex: 'amountCents',
      key: 'amountCents',
      width: 140,
      align: 'right',
      render: (value: number) => formatAmount(value),
    },
    {
      title: '回款方式',
      dataIndex: 'method',
      key: 'method',
      width: 106,
      render: (value: PaymentListItem['method']) => PAYMENT_METHOD_LABELS[value],
    },
    {
      title: '流水号',
      dataIndex: 'referenceNo',
      key: 'referenceNo',
      width: 140,
      render: (value: string) => (value === '' ? '—' : value),
    },
    {
      title: '冲抵摘要',
      key: 'allocationSummary',
      width: 240,
      render: (_value, record) => (
        <span className={record.status === 'voided' ? 'payment-voided-text' : undefined}>
          {record.allocationSummary === ''
            ? formatAllocationSummaryText(record.allocations, record.status)
            : record.allocationSummary}
        </span>
      ),
    },
    ...(variant === 'deal'
      ? [
          {
            title: '备注',
            dataIndex: 'remark',
            key: 'remark',
            width: 150,
            render: (value: string) => (value === '' ? '—' : value),
          },
        ]
      : []),
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (value: PaymentListItem['status']) => <PaymentRecordStatusTag status={value} />,
    },
  ];

  if (
    onView !== undefined ||
    onEdit !== undefined ||
    onVoid !== undefined ||
    onRestore !== undefined
  ) {
    columns.push({
      title: '操作',
      key: 'actions',
      width: 190,
      fixed: 'right',
      render: (_value, record) => (
        <Space size={0} wrap>
          {onView !== undefined && (
            <Button type="link" size="small" onClick={() => onView(record)}>
              查看
            </Button>
          )}
          {record.status === 'active' && onEdit !== undefined && (
            <Button type="link" size="small" onClick={() => onEdit(record)}>
              编辑
            </Button>
          )}
          {record.status === 'active' && onVoid !== undefined && (
            <Button type="link" size="small" danger onClick={() => onVoid(record)}>
              作废
            </Button>
          )}
          {record.status === 'voided' && onRestore !== undefined && (
            <Button type="link" size="small" onClick={() => onRestore(record)}>
              恢复
            </Button>
          )}
        </Space>
      ),
    });
  }

  return (
    <div className="ui-table-scroll">
      <Table<PaymentListItem>
        rowKey="id"
        size="small"
        loading={loading}
        pagination={pagination}
        dataSource={[...payments]}
        columns={columns}
        onChange={onChange}
        scroll={{ x: variant === 'global' ? 1250 : 1000 }}
      />
    </div>
  );
}
