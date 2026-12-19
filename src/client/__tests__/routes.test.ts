import { describe, expect, it } from 'vitest';
import { NAV_ITEMS, resolveActiveNavKey } from '../routes';

describe('routes 一级导航配置', () => {
  it('包含六个一级导航且顺序与路径正确', () => {
    expect(NAV_ITEMS.map((item) => ({ label: item.label, path: item.path }))).toEqual([
      { label: '工作总览', path: '/' },
      { label: '客户管理', path: '/customers' },
      { label: '成交回款', path: '/deals' },
      { label: '费用管理', path: '/expenses' },
      { label: '资料中心', path: '/materials' },
      { label: '数据统计', path: '/stats' },
    ]);
  });

  it('根路径与各一级导航路径匹配到对应导航键', () => {
    expect(resolveActiveNavKey('/')).toBe('workbench');
    expect(resolveActiveNavKey('/customers')).toBe('customers');
    expect(resolveActiveNavKey('/deals')).toBe('deals');
    expect(resolveActiveNavKey('/expenses')).toBe('expenses');
    expect(resolveActiveNavKey('/materials')).toBe('materials');
    expect(resolveActiveNavKey('/stats')).toBe('stats');
  });

  it('子路径归属对应一级导航，未知路径不高亮', () => {
    expect(resolveActiveNavKey('/customers/123')).toBe('customers');
    expect(resolveActiveNavKey('/deals/new')).toBe('deals');
    expect(resolveActiveNavKey('/customers-archive')).toBeUndefined();
    expect(resolveActiveNavKey('/unknown')).toBeUndefined();
    expect(resolveActiveNavKey('/customers/123')).not.toBe('workbench');
  });
});
