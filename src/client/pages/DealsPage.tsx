import { Tabs } from 'antd';
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { PaymentListItem } from '../../shared/api';
import { PageContainer } from '../components';
import { PaymentFormModal, type PaymentModalMode } from '../components/PaymentFormModal';
import { DealCustomersTab } from './deals/DealCustomersTab';
import { DealsListTab } from './deals/DealsListTab';
import { PaymentsTab } from './deals/PaymentsTab';

type DealsTabKey = 'customers' | 'deals' | 'payments';

function parseTab(raw: string | null): DealsTabKey {
  if (raw === 'deals' || raw === 'payments') {
    return raw;
  }
  return 'customers';
}

interface PaymentModalState {
  open: boolean;
  mode: PaymentModalMode;
  payment: PaymentListItem | null;
  initialDealId?: number;
  initialCustomerId?: number;
}

const CLOSED_PAYMENT_MODAL: PaymentModalState = {
  open: false,
  mode: 'create',
  payment: null,
};

export function DealsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseTab(searchParams.get('tab'));
  const [refreshToken, setRefreshToken] = useState(0);
  const [paymentModal, setPaymentModal] = useState<PaymentModalState>(CLOSED_PAYMENT_MODAL);

  const handleTabChange = useCallback(
    (key: string) => {
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        if (key === 'customers') {
          next.delete('tab');
        } else {
          next.set('tab', key);
        }
        return next;
      });
    },
    [setSearchParams],
  );

  const handleChanged = useCallback(() => {
    setRefreshToken((value) => value + 1);
  }, []);

  const openCreatePayment = useCallback(
    (options?: { initialDealId?: number; initialCustomerId?: number }) => {
      setPaymentModal({
        open: true,
        mode: 'create',
        payment: null,
        initialDealId: options?.initialDealId,
        initialCustomerId: options?.initialCustomerId,
      });
    },
    [],
  );

  const openViewPayment = useCallback((payment: PaymentListItem) => {
    setPaymentModal({ open: true, mode: 'view', payment });
  }, []);

  const openEditPayment = useCallback((payment: PaymentListItem) => {
    setPaymentModal({ open: true, mode: 'edit', payment });
  }, []);

  const closePaymentModal = useCallback(() => {
    setPaymentModal(CLOSED_PAYMENT_MODAL);
  }, []);

  const handlePaymentSaved = useCallback(() => {
    setPaymentModal(CLOSED_PAYMENT_MODAL);
    setRefreshToken((value) => value + 1);
  }, []);

  return (
    <PageContainer>
      <div className="ui-page-header">
        <div className="ui-page-heading">
          <h1 className="ui-page-title">成交与回款</h1>
          <p className="ui-page-desc">成交客户、成交单与回款记录统一管理，回款状态实时计算。</p>
        </div>
      </div>

      <Tabs
        activeKey={activeTab}
        onChange={handleTabChange}
        items={[
          {
            key: 'customers',
            label: '成交客户',
            children: (
              <DealCustomersTab
                refreshToken={refreshToken}
                onRegisterPayment={(options) => openCreatePayment(options)}
              />
            ),
          },
          {
            key: 'deals',
            label: '成交单',
            children: <DealsListTab refreshToken={refreshToken} />,
          },
          {
            key: 'payments',
            label: '回款记录',
            children: (
              <PaymentsTab
                refreshToken={refreshToken}
                onRegisterPayment={(options) => openCreatePayment(options)}
                onChanged={handleChanged}
                onView={openViewPayment}
                onEdit={openEditPayment}
              />
            ),
          },
        ]}
      />

      <PaymentFormModal
        open={paymentModal.open}
        mode={paymentModal.mode}
        payment={paymentModal.payment}
        initialDealId={paymentModal.initialDealId}
        initialCustomerId={paymentModal.initialCustomerId}
        onClose={closePaymentModal}
        onSaved={handlePaymentSaved}
      />
    </PageContainer>
  );
}
