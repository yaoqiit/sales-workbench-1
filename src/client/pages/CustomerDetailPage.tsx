import {
  App as AntdApp,
  Alert,
  Button,
  Card,
  Descriptions,
  Space,
  Table,
  Tabs,
  Tag,
  type DescriptionsProps,
  type TableProps,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type {
  CustomerDetailData,
  DealDetailData,
  ExpenseListItem,
  FollowUp,
  PaymentListItem,
} from '../../shared/api';
import type { Contact, CustomerStage } from '../../shared/domain';
import {
  CUSTOMER_INTENTION_LABELS,
  CUSTOMER_SOURCE_LABELS,
  CUSTOMER_STAGE_LABELS,
  CUSTOMER_STAGE_TAG_COLORS,
  CUSTOMER_TYPE_LABELS,
} from '../../shared/labels';
import { formatCents } from '../../shared/money';
import {
  ApiClientError,
  contactApi,
  customerApi,
  expenseApi,
  followUpApi,
  paymentApi,
} from '../api';
import {
  ContactFormModal,
  CustomerFormModal,
  EmptyState,
  ErrorState,
  ExpenseFormModal,
  FollowUpFormModal,
  LoadingState,
  PageContainer,
} from '../components';
import { PaymentFormModal, type PaymentModalMode } from '../components/PaymentFormModal';
import { PaymentStatusTag } from '../components/PaymentTables';
import { formatAmount, formatDateOnly, formatDateTime } from '../format';
import { CustomerDealsTab } from './CustomerDealsTab';
import { CustomerExpensesTab } from './CustomerExpensesTab';
import { CustomerFollowUpsTab, FollowUpList } from './CustomerFollowUpsTab';

const TAB_KEYS = ['overview', 'followups', 'deals', 'expenses'] as const;

interface PaymentModalState {
  open: boolean;
  mode: PaymentModalMode;
  payment: PaymentListItem | null;
  initialDealId?: number;
}

const CLOSED_PAYMENT_MODAL: PaymentModalState = {
  open: false,
  mode: 'create',
  payment: null,
};

function parseCustomerId(raw: string | undefined): number | null {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) {
    return null;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function CustomerDetailPage() {
  const { message, modal } = AntdApp.useApp();
  const { customerId: rawCustomerId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const customerId = parseCustomerId(rawCustomerId);

  const [detail, setDetail] = useState<CustomerDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [activeTab, setActiveTab] = useState<string>(() => {
    const tab = searchParams.get('tab');
    return TAB_KEYS.find((key) => key === tab) ?? 'overview';
  });
  const [editCustomerOpen, setEditCustomerOpen] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [deals, setDeals] = useState<DealDetailData[] | null>(null);
  const [dealsLoading, setDealsLoading] = useState(false);
  const [dealsError, setDealsError] = useState<string | null>(null);
  const [dealsReloadKey, setDealsReloadKey] = useState(0);
  const [paymentModal, setPaymentModal] = useState<PaymentModalState>(CLOSED_PAYMENT_MODAL);
  const [followUps, setFollowUps] = useState<FollowUp[] | null>(null);
  const [followUpsLoading, setFollowUpsLoading] = useState(false);
  const [followUpsError, setFollowUpsError] = useState<string | null>(null);
  const [followUpsReloadKey, setFollowUpsReloadKey] = useState(0);
  const [followUpModal, setFollowUpModal] = useState<{
    open: boolean;
    followUp: FollowUp | null;
  }>({ open: false, followUp: null });
  const [expenses, setExpenses] = useState<ExpenseListItem[] | null>(null);
  const [expensesLoading, setExpensesLoading] = useState(false);
  const [expensesError, setExpensesError] = useState<string | null>(null);
  const [expensesReloadKey, setExpensesReloadKey] = useState(0);
  const [expenseModal, setExpenseModal] = useState<{
    open: boolean;
    expense: ExpenseListItem | null;
  }>({ open: false, expense: null });

  const reload = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  const reloadFollowUps = useCallback(() => {
    setFollowUpsReloadKey((value) => value + 1);
  }, []);

  const reloadExpenses = useCallback(() => {
    setExpensesReloadKey((value) => value + 1);
  }, []);

  const reloadDeals = useCallback(() => {
    setDealsReloadKey((value) => value + 1);
  }, []);

  const refreshAfterPaymentChange = useCallback(() => {
    setReloadKey((value) => value + 1);
    setDealsReloadKey((value) => value + 1);
  }, []);

  const handleBack = useCallback(() => {
    if (location.key !== 'default') {
      navigate(-1);
    } else {
      navigate('/customers');
    }
  }, [location.key, navigate]);

  useEffect(() => {
    if (customerId === null) {
      setDetail(null);
      setLoading(false);
      setErrorMessage('客户不存在或已被移除');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    customerApi
      .get(customerId)
      .then((data) => {
        if (!cancelled) {
          setDetail(data);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDetail(null);
          setErrorMessage(
            error instanceof ApiClientError ? error.message : '加载客户详情失败，请稍后重试',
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
  }, [customerId, reloadKey]);

  useEffect(() => {
    if (activeTab !== 'deals' || customerId === null) {
      return;
    }
    let cancelled = false;
    setDealsLoading(true);
    setDealsError(null);
    customerApi
      .listDeals(customerId)
      .then((data) => {
        if (!cancelled) {
          setDeals(data);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDealsError(
            error instanceof ApiClientError ? error.message : '加载成交与回款失败，请稍后重试',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setDealsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, customerId, dealsReloadKey]);

  useEffect(() => {
    if (customerId === null) {
      setFollowUps(null);
      setFollowUpsError(null);
      return;
    }
    let cancelled = false;
    setFollowUpsLoading(true);
    setFollowUpsError(null);
    followUpApi
      .list(customerId)
      .then((list) => {
        if (!cancelled) {
          setFollowUps(list);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setFollowUpsError(
            error instanceof ApiClientError ? error.message : '加载跟进记录失败，请稍后重试',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setFollowUpsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [customerId, followUpsReloadKey]);

  useEffect(() => {
    if (activeTab !== 'expenses' || customerId === null) {
      return;
    }
    let cancelled = false;
    setExpensesLoading(true);
    setExpensesError(null);
    expenseApi
      .list({
        customerId,
        status: 'active',
        sortBy: 'expenseDate',
        sortOrder: 'desc',
        pageSize: 100,
      })
      .then((result) => {
        if (!cancelled) {
          setExpenses(result.items);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setExpensesError(
            error instanceof ApiClientError ? error.message : '加载费用记录失败，请稍后重试',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setExpensesLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, customerId, expensesReloadKey]);

  const openCreatePayment = (initialDealId?: number) => {
    setPaymentModal({ open: true, mode: 'create', payment: null, initialDealId });
  };

  const closePaymentModal = () => {
    setPaymentModal(CLOSED_PAYMENT_MODAL);
  };

  const handlePaymentSaved = () => {
    setPaymentModal(CLOSED_PAYMENT_MODAL);
    refreshAfterPaymentChange();
  };

  const handleVoidPayment = (payment: PaymentListItem) => {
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
          refreshAfterPaymentChange();
        } catch (error) {
          message.error(
            error instanceof ApiClientError ? error.message : '作废回款失败，请稍后重试',
          );
        }
      },
    });
  };

  const handleRestorePayment = (payment: PaymentListItem) => {
    modal.confirm({
      title: '确认恢复该笔回款？',
      content: '恢复后该笔回款将重新参与冲抵与统计；若金额超过当前未收总额将无法恢复。',
      okText: '确认恢复',
      cancelText: '取消',
      onOk: async () => {
        try {
          await paymentApi.restore(payment.id);
          message.success('回款记录已恢复');
          refreshAfterPaymentChange();
        } catch (error) {
          message.error(
            error instanceof ApiClientError ? error.message : '恢复回款失败，请稍后重试',
          );
        }
      },
    });
  };

  const openCreateFollowUp = () => setFollowUpModal({ open: true, followUp: null });
  const openEditFollowUp = (followUp: FollowUp) => setFollowUpModal({ open: true, followUp });
  const closeFollowUpModal = () => setFollowUpModal({ open: false, followUp: null });

  const handleFollowUpSaved = () => {
    setFollowUpModal({ open: false, followUp: null });
    reload();
    reloadFollowUps();
  };

  const handleDeleteFollowUp = (followUp: FollowUp) => {
    modal.confirm({
      title: '确认删除该条跟进记录？',
      content: '删除后不可恢复；客户的最后跟进时间与下次跟进时间将按剩余记录自动重算。',
      okText: '确认删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await followUpApi.remove(followUp.id);
          message.success('跟进记录已删除');
          reload();
          reloadFollowUps();
        } catch (error) {
          message.error(
            error instanceof ApiClientError ? error.message : '删除跟进记录失败，请稍后重试',
          );
        }
      },
    });
  };

  const refreshAfterExpenseChange = () => {
    reload();
    reloadExpenses();
    reloadDeals();
  };

  const openCreateExpense = () => setExpenseModal({ open: true, expense: null });
  const openEditExpense = (expense: ExpenseListItem) =>
    setExpenseModal({ open: true, expense });
  const closeExpenseModal = () => setExpenseModal({ open: false, expense: null });

  const handleExpenseSaved = () => {
    setExpenseModal({ open: false, expense: null });
    refreshAfterExpenseChange();
  };

  const handleVoidExpense = (expense: ExpenseListItem) => {
    modal.confirm({
      title: '确认作废该笔费用？',
      content: `作废后该笔费用（${formatAmount(expense.amountCents)} 元）不再计入费用总额、待报销金额与净贡献，记录保留在“已作废”中，可在费用页恢复。`,
      okText: '确认作废',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await expenseApi.void(expense.id);
          message.success('费用记录已作废');
          refreshAfterExpenseChange();
        } catch (error) {
          message.error(
            error instanceof ApiClientError ? error.message : '作废费用失败，请稍后重试',
          );
        }
      },
    });
  };

  const backButton = (
    <Button type="link" size="small" className="customer-back-button" onClick={handleBack}>
      ← 返回客户列表
    </Button>
  );

  if (loading && detail === null) {
    return (
      <PageContainer>
        <div>{backButton}</div>
        <LoadingState tip="正在加载客户详情" />
      </PageContainer>
    );
  }

  if (detail === null) {
    return (
      <PageContainer>
        <div>{backButton}</div>
        <ErrorState
          title="无法加载客户"
          message={errorMessage ?? '客户不存在或已被移除'}
          onRetry={customerId === null ? undefined : reload}
        />
      </PageContainer>
    );
  }

  const { customer, tags, contacts } = detail;
  const archived = customer.archivedAt !== null;
  const metrics = detail.metrics ?? {
    customerId: customer.id,
    customerName: customer.name,
    dealCount: 0,
    totalDealAmountCents: 0,
    totalPaidCents: 0,
    receivableCents: 0,
    overdueCents: 0,
    paymentStatus: null,
    associatedExpenseCents: 0,
    netContributionCents: 0,
    lastDealDate: null,
    lastPaymentDate: null,
    nextDueDate: null,
  };

  const handleArchive = () => {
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

  const handleRestore = () => {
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

  const openCreateContact = () => {
    setEditingContact(null);
    setContactModalOpen(true);
  };

  const openEditContact = (contact: Contact) => {
    setEditingContact(contact);
    setContactModalOpen(true);
  };

  const handleDeleteContact = (contact: Contact) => {
    modal.confirm({
      title: '确认删除该联系人？',
      content: `删除联系人「${contact.name}」后不可恢复。`,
      okText: '确认删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await contactApi.remove(contact.id);
          message.success('联系人已删除');
          reload();
        } catch (error) {
          message.error(
            error instanceof ApiClientError ? error.message : '删除联系人失败，请稍后重试',
          );
        }
      },
    });
  };

  const infoItems: DescriptionsProps['items'] = [
    { key: 'name', label: '客户名称', children: customer.name },
    { key: 'type', label: '客户类型', children: CUSTOMER_TYPE_LABELS[customer.type] },
    {
      key: 'stage',
      label: '客户阶段',
      children: (
        <Tag color={CUSTOMER_STAGE_TAG_COLORS[customer.stage as CustomerStage]}>
          {CUSTOMER_STAGE_LABELS[customer.stage]}
        </Tag>
      ),
    },
    {
      key: 'intention',
      label: '意向等级',
      children: CUSTOMER_INTENTION_LABELS[customer.intention],
    },
    { key: 'source', label: '客户来源', children: CUSTOMER_SOURCE_LABELS[customer.source] },
    {
      key: 'industry',
      label: '所属行业',
      children: customer.industry === '' ? '—' : customer.industry,
    },
    {
      key: 'tags',
      label: '标签',
      children:
        tags.length === 0 ? (
          '—'
        ) : (
          <Space size={[4, 4]} wrap>
            {tags.map((tag) => (
              <Tag key={tag.id}>{tag.name}</Tag>
            ))}
          </Space>
        ),
    },
    ...(customer.lostReason === null
      ? []
      : [{ key: 'lostReason', label: '流失原因', children: customer.lostReason }]),
    {
      key: 'lastFollowUpAt',
      label: '最后跟进时间',
      children: formatDateTime(customer.lastFollowUpAt),
    },
    {
      key: 'nextFollowUpDate',
      label: '下次跟进时间',
      children: formatDateOnly(customer.nextFollowUpDate),
      ...(customer.lostReason === null ? { span: 2 } : {}),
    },
    {
      key: 'remark',
      label: '备注',
      children: customer.remark === '' ? '—' : customer.remark,
      span: 2,
    },
    { key: 'createdAt', label: '创建时间', children: formatDateTime(customer.createdAt) },
    { key: 'updatedAt', label: '更新时间', children: formatDateTime(customer.updatedAt) },
  ];

  const contactColumns: NonNullable<TableProps<Contact>['columns']> = [
    {
      title: '姓名',
      dataIndex: 'name',
      key: 'name',
      width: 160,
      render: (value: string, record) => (
        <Space size="small" wrap>
          <span>{value}</span>
          {record.isPrimary && <Tag color="blue">主要联系人</Tag>}
        </Space>
      ),
    },
    {
      title: '手机号',
      dataIndex: 'phone',
      key: 'phone',
      width: 130,
      render: (value: string | null) => value ?? '—',
    },
    {
      title: '微信号',
      dataIndex: 'wechat',
      key: 'wechat',
      width: 140,
      render: (value: string) => (value === '' ? '—' : value),
    },
    {
      title: '职务/角色',
      dataIndex: 'roleTitle',
      key: 'roleTitle',
      width: 130,
      render: (value: string) => (value === '' ? '—' : value),
    },
    {
      title: '备注',
      dataIndex: 'remark',
      key: 'remark',
      render: (value: string) => (value === '' ? '—' : value),
    },
  ];
  if (!archived) {
    contactColumns.push({
      title: '操作',
      key: 'actions',
      width: 130,
      render: (_value, record) => (
        <Space size="small">
          <Button type="link" size="small" onClick={() => openEditContact(record)}>
            编辑
          </Button>
          <Button type="link" size="small" danger onClick={() => handleDeleteContact(record)}>
            删除
          </Button>
        </Space>
      ),
    });
  }

  const overview = (
    <div className="customer-stack">
      <Card className="ui-card" title="基础信息">
        <Descriptions column={{ xs: 1, sm: 1, md: 2 }} items={infoItems} />
      </Card>

      <Card
        className="ui-card"
        title="联系人"
        extra={
          <Button type="primary" onClick={openCreateContact} disabled={archived}>
            新增联系人
          </Button>
        }
      >
        <Table<Contact>
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={contacts}
          columns={contactColumns}
          scroll={{ x: 760 }}
          locale={{
            emptyText: (
              <EmptyState
                title="暂无联系人"
                description="添加联系人后可记录对接人姓名、手机号、微信号与职务。"
              />
            ),
          }}
        />
      </Card>

      <Card
        className="ui-card"
        title="关键指标"
        extra={
          metrics.paymentStatus === null ? undefined : (
            <PaymentStatusTag status={metrics.paymentStatus} />
          )
        }
      >
        <div className="customer-metric-grid">
          <div className="customer-metric-item">
            <div className="customer-metric-label">累计成交</div>
            <div className="customer-metric-value">
              {formatAmount(metrics.totalDealAmountCents)} 元
            </div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">累计回款</div>
            <div className="customer-metric-value">{formatAmount(metrics.totalPaidCents)} 元</div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">待收</div>
            <div className="customer-metric-value">{formatAmount(metrics.receivableCents)} 元</div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">逾期</div>
            <div className="customer-metric-value">{formatAmount(metrics.overdueCents)} 元</div>
          </div>
          <div className="customer-metric-item">
            <div className="customer-metric-label">累计费用</div>
            <div className="customer-metric-value">
              {formatAmount(metrics.associatedExpenseCents)} 元
            </div>
          </div>
        </div>
        <p className="customer-footnote-text">
          口径说明：以上指标按客户名下全部生效成交单与生效关联费用实时计算；净贡献 = 累计回款 −
          关联费用，仅作复盘参考，非利润。
        </p>
      </Card>

      <Card
        className="ui-card"
        title="最近跟进动态"
        extra={
          <Space size="small">
            <Button type="link" size="small" onClick={() => setActiveTab('followups')}>
              查看全部
            </Button>
            {!archived && (
              <Button type="primary" size="small" onClick={openCreateFollowUp}>
                写跟进
              </Button>
            )}
          </Space>
        }
      >
        {followUpsLoading && followUps === null ? (
          <LoadingState tip="正在加载跟进记录" />
        ) : followUpsError !== null && followUps === null ? (
          <ErrorState
            title="无法加载跟进记录"
            message={followUpsError}
            onRetry={reloadFollowUps}
          />
        ) : followUps === null || followUps.length === 0 ? (
          <EmptyState
            title="暂无跟进记录"
            description="点击右上角“写跟进”，记录第一次沟通并设置下次跟进时间。"
          />
        ) : (
          <FollowUpList followUps={followUps.slice(0, 5)} compact archived={archived} />
        )}
      </Card>
    </div>
  );

  return (
    <PageContainer>
      <div className="ui-page-header">
        <div className="ui-page-heading">
          <div>{backButton}</div>
          <h1 className="ui-page-title">{customer.name}</h1>
          <p className="ui-page-desc">
            客户编号 #{customer.id} · 创建于 {formatDateTime(customer.createdAt)}
          </p>
        </div>
        <div className="ui-actions">
          {archived ? (
            <Button type="primary" onClick={handleRestore}>
              恢复客户
            </Button>
          ) : (
            <>
              <Button type="primary" onClick={() => setEditCustomerOpen(true)}>
                编辑客户
              </Button>
              <Button danger onClick={handleArchive}>
                归档客户
              </Button>
            </>
          )}
        </div>
      </div>

      {archived && (
        <Alert
          type="warning"
          showIcon
          role="status"
          title="该客户已归档"
          description="归档期间客户资料与联系人不可编辑，恢复后可继续维护。"
        />
      )}

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          { key: 'overview', label: '概览', children: overview },
          {
            key: 'followups',
            label: '跟进记录',
            children: (
              <CustomerFollowUpsTab
                followUps={followUps}
                loading={followUpsLoading && followUps === null}
                errorMessage={followUpsError}
                archived={archived}
                onRetry={reloadFollowUps}
                onCreate={openCreateFollowUp}
                onEdit={openEditFollowUp}
                onDelete={handleDeleteFollowUp}
              />
            ),
          },
          {
            key: 'deals',
            label: '成交与回款',
            children: (
              <CustomerDealsTab
                deals={deals}
                loading={dealsLoading}
                errorMessage={dealsError}
                archived={archived}
                metrics={metrics}
                onRetry={reloadDeals}
                onCreatePayment={openCreatePayment}
                onViewPayment={(payment) => setPaymentModal({ open: true, mode: 'view', payment })}
                onEditPayment={(payment) => setPaymentModal({ open: true, mode: 'edit', payment })}
                onVoidPayment={handleVoidPayment}
                onRestorePayment={handleRestorePayment}
              />
            ),
          },
          {
            key: 'expenses',
            label: '费用',
            children: (
              <CustomerExpensesTab
                customerId={customer.id}
                expenses={expenses}
                loading={expensesLoading && expenses === null}
                errorMessage={expensesError}
                archived={archived}
                onRetry={reloadExpenses}
                onCreate={openCreateExpense}
                onEdit={openEditExpense}
                onVoid={handleVoidExpense}
              />
            ),
          },
        ]}
      />

      <CustomerFormModal
        open={editCustomerOpen}
        customer={customer}
        initialTags={tags}
        onClose={() => setEditCustomerOpen(false)}
        onSaved={() => {
          setEditCustomerOpen(false);
          reload();
        }}
      />

      <ContactFormModal
        open={contactModalOpen}
        customerId={customer.id}
        contact={editingContact}
        defaultPrimary={contacts.length === 0}
        onClose={() => {
          setContactModalOpen(false);
          setEditingContact(null);
        }}
        onSaved={() => {
          setContactModalOpen(false);
          setEditingContact(null);
          reload();
        }}
      />

      <PaymentFormModal
        open={paymentModal.open}
        mode={paymentModal.mode}
        payment={paymentModal.payment}
        initialDealId={paymentModal.initialDealId}
        onClose={closePaymentModal}
        onSaved={handlePaymentSaved}
      />

      <FollowUpFormModal
        open={followUpModal.open}
        customerId={followUpModal.followUp === null ? customer.id : undefined}
        customerName={customer.name}
        followUp={followUpModal.followUp}
        onClose={closeFollowUpModal}
        onSaved={handleFollowUpSaved}
      />

      <ExpenseFormModal
        open={expenseModal.open}
        expense={expenseModal.expense}
        initialCustomerId={customer.id}
        lockCustomer
        onClose={closeExpenseModal}
        onSaved={handleExpenseSaved}
      />
    </PageContainer>
  );
}
