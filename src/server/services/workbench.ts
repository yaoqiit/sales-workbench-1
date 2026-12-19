import type { WorkbenchData } from '../../shared/api';
import { sumCents } from '../../shared/money';
import type { ServiceContext } from './context';
import { getDashboardReminders } from './dashboard';
import { listPendingReimbursementViews } from './expenses';
import { getMonthlyOverview, validateMonth } from './stats';
import { assertId } from './validation';

export function getWorkbenchData(
  ctx: ServiceContext,
  accountId: number,
  monthInput?: string,
): WorkbenchData {
  const account = assertId('accountId', accountId, '账号 ID');
  const month = validateMonth(monthInput ?? ctx.clock.today().slice(0, 7));
  const overview = getMonthlyOverview(ctx, account, month);
  const reminders = getDashboardReminders(ctx, account);
  const pendingItems = listPendingReimbursementViews(ctx, account);
  return {
    month,
    overview,
    reminders: {
      ...reminders,
      pendingReimbursements: {
        totalCents: sumCents(pendingItems.map((item) => item.amountCents)),
        items: pendingItems,
      },
    },
  };
}
