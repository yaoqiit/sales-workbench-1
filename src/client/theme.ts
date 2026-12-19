export interface DesignTokens {
  color: {
    primary: string;
    primaryHover: string;
    primarySoft: string;
    success: string;
    warning: string;
    error: string;
    text: string;
    textSecondary: string;
    textTertiary: string;
    border: string;
    borderSecondary: string;
    bgLayout: string;
    bgContainer: string;
    bgSubtle: string;
  };
  spacing: {
    xs: number;
    sm: number;
    md: number;
    lg: number;
    xl: number;
    xxl: number;
  };
  radius: {
    sm: number;
    md: number;
    lg: number;
  };
  font: {
    family: string;
    sizeXs: number;
    sizeSm: number;
    sizeBase: number;
    sizeMd: number;
    sizeLg: number;
    sizeXl: number;
  };
  layout: {
    siderWidth: number;
    mobileHeaderHeight: number;
    contentMaxWidth: number;
  };
}

/**
 * 设计基础值。styles.css 中的 :root CSS 变量需与本文件保持一致，
 * Ant Design 主题（appTheme）也由此派生。
 */
export const designTokens: DesignTokens = {
  color: {
    primary: '#2563eb',
    primaryHover: '#1d4ed8',
    primarySoft: '#eff6ff',
    success: '#16a34a',
    warning: '#d97706',
    error: '#dc2626',
    text: '#1f2329',
    textSecondary: '#5c6370',
    textTertiary: '#8a9099',
    border: '#d9dde3',
    borderSecondary: '#eceef2',
    bgLayout: '#f5f6f8',
    bgContainer: '#ffffff',
    bgSubtle: '#f7f8fa',
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    xxl: 32,
  },
  radius: {
    sm: 4,
    md: 8,
    lg: 12,
  },
  font: {
    family:
      "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
    sizeXs: 12,
    sizeSm: 13,
    sizeBase: 14,
    sizeMd: 16,
    sizeLg: 20,
    sizeXl: 24,
  },
  layout: {
    siderWidth: 220,
    mobileHeaderHeight: 56,
    contentMaxWidth: 1200,
  },
};
