export type NavKey = 'workbench' | 'customers' | 'deals' | 'expenses' | 'materials' | 'stats';

export interface NavItem {
  key: NavKey;
  path: string;
  label: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { key: 'workbench', path: '/', label: '工作总览' },
  { key: 'customers', path: '/customers', label: '客户管理' },
  { key: 'deals', path: '/deals', label: '成交回款' },
  { key: 'expenses', path: '/expenses', label: '费用管理' },
  { key: 'materials', path: '/materials', label: '资料中心' },
  { key: 'stats', path: '/stats', label: '数据统计' },
];

export function resolveActiveNavKey(pathname: string): NavKey | undefined {
  if (pathname === '/') {
    return 'workbench';
  }
  for (const item of NAV_ITEMS) {
    if (item.path !== '/' && (pathname === item.path || pathname.startsWith(`${item.path}/`))) {
      return item.key;
    }
  }
  return undefined;
}

export function findNavItemByKey(key: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => item.key === key);
}
