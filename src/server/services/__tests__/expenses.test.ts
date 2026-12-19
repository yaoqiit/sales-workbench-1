import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppError } from '../../errors';
import { archiveCustomer, createCustomer } from '../customers';
import { createDeal, voidDeal } from '../deals';
import { createExpense, getExpense, restoreExpense, updateExpense, voidExpense } from '../expenses';
import { captureAppError, closeTestEnv, createTestEnv, type TestEnv } from './helpers';

let env: TestEnv;

beforeEach(() => {
  env = createTestEnv();
});

afterEach(() => {
  closeTestEnv(env);
});

function expectError(fn: () => unknown, code: string): AppError {
  const error = captureAppError(fn);
  expect(error.code).toBe(code);
  return error;
}

describe('费用规则（EXP-R1 ～ EXP-R7）', () => {
  it('写入校验、支付方与报销状态联动、金额与日期边界', () => {
    const unlinked = createExpense(env, env.accountId, {
      expenseDate: '2026-12-18',
      category: 'business_entertainment',
      amountCents: 1234,
      description: '客户午餐',
    });
    expect(unlinked).toMatchObject({
      customerId: null,
      dealId: null,
      payer: 'personal_advance',
      reimbursementStatus: 'pending',
      status: 'active',
      merchant: '',
      remark: '',
    });

    const selfPaid = createExpense(env, env.accountId, {
      expenseDate: '2026-12-17',
      category: 'travel',
      amountCents: 500,
      description: '打车',
      payer: 'personal_self',
    });
    expect(selfPaid.reimbursementStatus).toBe('not_required');
    expectError(
      () =>
        createExpense(env, env.accountId, {
          expenseDate: '2026-12-17',
          category: 'travel',
          amountCents: 500,
          description: '打车',
          payer: 'company_direct',
          reimbursementStatus: 'pending',
        }),
      'VALIDATION_ERROR',
    );
    expectError(
      () =>
        createExpense(env, env.accountId, {
          expenseDate: '2026-12-17',
          category: 'travel',
          amountCents: 500,
          description: '打车',
          payer: 'personal_advance',
          reimbursementStatus: 'not_required',
        }),
      'VALIDATION_ERROR',
    );
    const reimbursed = createExpense(env, env.accountId, {
      expenseDate: '2026-12-16',
      category: 'gift',
      amountCents: 800,
      description: '礼品',
      payer: 'personal_advance',
      reimbursementStatus: 'reimbursed',
    });
    expect(reimbursed.reimbursementStatus).toBe('reimbursed');

    expectError(
      () =>
        createExpense(env, env.accountId, {
          expenseDate: '2026-12-19',
          category: 'gift',
          amountCents: 100,
          description: '未来费用',
        }),
      'VALIDATION_ERROR',
    );
    expectError(
      () =>
        createExpense(env, env.accountId, {
          expenseDate: '2026-12-18',
          category: 'gift',
          amountCents: 0,
          description: '零金额',
        }),
      'VALIDATION_ERROR',
    );
    expectError(
      () =>
        createExpense(env, env.accountId, {
          expenseDate: '2026-12-18',
          category: 'gift',
          amountCents: 1.5,
          description: '小数位过多',
        }),
      'VALIDATION_ERROR',
    );
    expectError(
      () =>
        createExpense(env, env.accountId, {
          expenseDate: '2026-12-18',
          category: 'gift',
          amountCents: 10_000_000_000,
          description: '超额',
        }),
      'VALIDATION_ERROR',
    );
    expectError(
      () =>
        createExpense(env, env.accountId, {
          expenseDate: '2026-12-18',
          category: 'gift',
          amountCents: 100,
          description: '   ',
        }),
      'VALIDATION_ERROR',
    );
    expectError(
      () =>
        createExpense(env, env.accountId, {
          expenseDate: '2026-12-18',
          category: 'gift',
          amountCents: 100,
          description: '超长备注',
          remark: 'x'.repeat(501),
        }),
      'VALIDATION_ERROR',
    );
  });

  it('EXP-R2：成交单关联自动带出客户、客户不一致拒绝，修改客户自动清空不匹配的成交单', () => {
    const customerA = createCustomer(env, env.accountId, { name: '费用客户A' });
    const customerB = createCustomer(env, env.accountId, { name: '费用客户B' });
    const dealA = createDeal(env, env.accountId, {
      customerId: customerA.id,
      name: 'A成交单',
      dealDate: '2026-12-10',
      amountCents: 10000,
    });

    const autoCustomer = createExpense(env, env.accountId, {
      expenseDate: '2026-12-12',
      category: 'sample',
      amountCents: 300,
      description: '样品',
      dealId: dealA.id,
    });
    expect(autoCustomer.customerId).toBe(customerA.id);
    expect(autoCustomer.dealId).toBe(dealA.id);

    const mismatch = expectError(
      () =>
        createExpense(env, env.accountId, {
          expenseDate: '2026-12-12',
          category: 'sample',
          amountCents: 300,
          description: '跨客户成交单',
          customerId: customerB.id,
          dealId: dealA.id,
        }),
      'VALIDATION_ERROR',
    );
    expect(mismatch.message).toContain('必须属于所选客户');

    const cleared = updateExpense(env, env.accountId, autoCustomer.id, {
      customerId: customerB.id,
    });
    expect(cleared.customerId).toBe(customerB.id);
    expect(cleared.dealId).toBeNull();

    const clearedAll = updateExpense(env, env.accountId, autoCustomer.id, { customerId: null });
    expect(clearedAll.customerId).toBeNull();
    expect(clearedAll.dealId).toBeNull();

    expectError(
      () =>
        updateExpense(env, env.accountId, autoCustomer.id, {
          customerId: customerB.id,
          dealId: dealA.id,
        }),
      'VALIDATION_ERROR',
    );

    const voidDealA = createDeal(env, env.accountId, {
      customerId: customerA.id,
      name: '待作废成交',
      dealDate: '2026-12-10',
      amountCents: 5000,
    });
    voidDeal(env, env.accountId, voidDealA.id, { fallbackStage: 'following' });
    const voidedLink = expectError(
      () =>
        createExpense(env, env.accountId, {
          expenseDate: '2026-12-12',
          category: 'other',
          amountCents: 300,
          description: '作废成交单费用',
          customerId: customerA.id,
          dealId: voidDealA.id,
        }),
      'VALIDATION_ERROR',
    );
    expect(voidedLink.message).toContain('只能关联生效成交单');

    archiveCustomer(env, env.accountId, customerB.id);
    expectError(
      () =>
        createExpense(env, env.accountId, {
          expenseDate: '2026-12-12',
          category: 'other',
          amountCents: 300,
          description: '归档客户费用',
          customerId: customerB.id,
        }),
      'CUSTOMER_ARCHIVED',
    );
  });

  it('EXP-R5：支付方切换时报销状态自动联动', () => {
    const customer = createCustomer(env, env.accountId, { name: '联动客户' });
    const expense = createExpense(env, env.accountId, {
      expenseDate: '2026-12-10',
      category: 'promotion',
      amountCents: 1000,
      description: '推广费用',
      customerId: customer.id,
    });
    expect(expense.reimbursementStatus).toBe('pending');

    expect(
      updateExpense(env, env.accountId, expense.id, { payer: 'personal_self' }).reimbursementStatus,
    ).toBe('not_required');
    expect(
      updateExpense(env, env.accountId, expense.id, { payer: 'personal_advance' })
        .reimbursementStatus,
    ).toBe('pending');
    expect(
      updateExpense(env, env.accountId, expense.id, { reimbursementStatus: 'reimbursed' })
        .reimbursementStatus,
    ).toBe('reimbursed');
    expect(
      updateExpense(env, env.accountId, expense.id, { payer: 'company_direct' })
        .reimbursementStatus,
    ).toBe('not_required');
    expect(
      updateExpense(env, env.accountId, expense.id, { payer: 'personal_advance' })
        .reimbursementStatus,
    ).toBe('pending');
    expectError(
      () =>
        updateExpense(env, env.accountId, expense.id, {
          reimbursementStatus: 'not_required',
        }),
      'VALIDATION_ERROR',
    );
  });

  it('EXP-R4/R7：费用作废后可恢复；成交单作废自动解除费用成交单关联并保留客户', () => {
    const customer = createCustomer(env, env.accountId, { name: '费用作废客户' });
    const deal = createDeal(env, env.accountId, {
      customerId: customer.id,
      name: '费用关联成交',
      dealDate: '2026-12-10',
      amountCents: 10000,
    });
    const expense = createExpense(env, env.accountId, {
      expenseDate: '2026-12-12',
      category: 'gift',
      amountCents: 600,
      description: '客户礼品',
      customerId: customer.id,
      dealId: deal.id,
    });

    const voided = voidExpense(env, env.accountId, expense.id);
    expect(voided.status).toBe('voided');
    expect(voided.voidedAt).not.toBeNull();
    expectError(() => voidExpense(env, env.accountId, expense.id), 'EXPENSE_NOT_ACTIVE');
    expectError(
      () => updateExpense(env, env.accountId, expense.id, { description: '修改' }),
      'EXPENSE_VOIDED',
    );

    voidDeal(env, env.accountId, deal.id, { fallbackStage: 'following' });
    const afterDealVoid = getExpense(env, env.accountId, expense.id);
    expect(afterDealVoid.dealId).toBeNull();
    expect(afterDealVoid.customerId).toBe(customer.id);
    expect(afterDealVoid.status).toBe('voided');

    const restored = restoreExpense(env, env.accountId, expense.id);
    expect(restored.status).toBe('active');
    expect(restored.voidedAt).toBeNull();
    expect(restored.dealId).toBeNull();
    expect(restored.customerId).toBe(customer.id);
    expectError(() => restoreExpense(env, env.accountId, expense.id), 'EXPENSE_NOT_VOIDED');
  });
});
