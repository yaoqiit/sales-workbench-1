import {
  AccountBookOutlined,
  AppstoreOutlined,
  BarChartOutlined,
  FolderOutlined,
  MoneyCollectOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { useState } from 'react';
import { App as AntdApp, Button, Drawer, Layout, Menu, type MenuProps } from 'antd';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ChangePasswordModal } from '../components/ChangePasswordModal';
import { findNavItemByKey, NAV_ITEMS, resolveActiveNavKey, type NavKey } from '../routes';
import { designTokens } from '../theme';

const { Content, Header, Sider } = Layout;

const NAV_ICONS: Record<NavKey, React.ReactNode> = {
  workbench: <AppstoreOutlined />,
  customers: <TeamOutlined />,
  deals: <MoneyCollectOutlined />,
  expenses: <AccountBookOutlined />,
  materials: <FolderOutlined />,
  stats: <BarChartOutlined />,
};

const menuItems: MenuProps['items'] = NAV_ITEMS.map((item) => ({
  key: item.key,
  icon: NAV_ICONS[item.key],
  label: item.label,
}));

function Brand() {
  return (
    <div className="app-brand">
      <span className="app-brand-mark" aria-hidden="true">
        销
      </span>
      <div className="app-brand-text">
        <span className="app-brand-name">销售工作台</span>
        <span className="app-brand-sub">个人版</span>
      </div>
    </div>
  );
}

interface UserPanelProps {
  username: string;
  loggingOut: boolean;
  onChangePassword(): void;
  onLogout(): void;
}

function UserPanel({ username, loggingOut, onChangePassword, onLogout }: UserPanelProps) {
  const avatarText = username.trim().slice(0, 1).toUpperCase() || '销';

  return (
    <div className="app-user-bar">
      <div className="app-user-card">
        <span className="app-user-avatar" aria-hidden="true">
          {avatarText}
        </span>
        <div className="app-user-info">
          <span className="app-user-label">当前账号</span>
          <span className="app-user-name">{username}</span>
        </div>
      </div>
      <div className="app-user-actions">
        <Button size="small" onClick={onChangePassword}>
          修改密码
        </Button>
        <Button size="small" danger loading={loggingOut} onClick={onLogout}>
          退出登录
        </Button>
      </div>
    </div>
  );
}

export function AppLayout() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { account, logout } = useAuth();
  const { message } = AntdApp.useApp();
  const activeKey = resolveActiveNavKey(location.pathname);
  const username = account?.username ?? '';

  const handleMenuClick: MenuProps['onClick'] = ({ key }) => {
    const item = findNavItemByKey(key);
    if (item !== undefined) {
      navigate(item.path);
      setDrawerOpen(false);
    }
  };

  const handleOpenChangePassword = () => {
    setDrawerOpen(false);
    setChangePasswordOpen(true);
  };

  const handleLogout = async () => {
    if (loggingOut) {
      return;
    }
    setLoggingOut(true);
    try {
      await logout();
      setDrawerOpen(false);
      navigate('/login', { replace: true });
    } catch {
      message.error('退出登录失败，请稍后重试');
      setLoggingOut(false);
    }
  };

  return (
    <Layout className="app-shell">
      <Sider width={designTokens.layout.siderWidth} className="app-sider" theme="light">
        <div className="app-sider-inner">
          <Brand />
          <nav className="app-nav" aria-label="主导航">
            <div className="app-nav-caption">功能导航</div>
            <Menu
              mode="inline"
              items={menuItems}
              selectedKeys={activeKey === undefined ? [] : [activeKey]}
              onClick={handleMenuClick}
            />
          </nav>
          <div className="app-sider-footer">
            <UserPanel
              username={username}
              loggingOut={loggingOut}
              onChangePassword={handleOpenChangePassword}
              onLogout={() => {
                void handleLogout();
              }}
            />
            <div className="app-sider-signature">销售人员个人工作台</div>
          </div>
        </div>
      </Sider>

      <Layout className="app-body">
        <Header className="app-mobile-header">
          <Button
            type="text"
            className="app-menu-button"
            aria-label="打开导航菜单"
            onClick={() => setDrawerOpen(true)}
          >
            <span className="app-menu-icon" aria-hidden="true" />
          </Button>
          <Brand />
        </Header>

        <Content className="app-content">
          <main className="app-content-inner">
            <Outlet />
          </main>
        </Content>
      </Layout>

      <Drawer
        title="导航"
        placement="left"
        size={248}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        className="app-nav-drawer"
      >
        <nav aria-label="移动端主导航">
          <div className="app-nav-caption">功能导航</div>
          <Menu
            mode="inline"
            items={menuItems}
            selectedKeys={activeKey === undefined ? [] : [activeKey]}
            onClick={handleMenuClick}
          />
        </nav>
        {drawerOpen && (
          <div className="app-drawer-user">
            <UserPanel
              username={username}
              loggingOut={loggingOut}
              onChangePassword={handleOpenChangePassword}
              onLogout={() => {
                void handleLogout();
              }}
            />
          </div>
        )}
      </Drawer>

      <ChangePasswordModal open={changePasswordOpen} onClose={() => setChangePasswordOpen(false)} />
    </Layout>
  );
}
