import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { LoadingState } from '../components';
import { useAuth } from './AuthContext';

export function ProtectedRoute() {
  const { status, sessionMessage } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="login-page">
        <LoadingState tip="正在验证登录状态" />
      </div>
    );
  }

  if (status === 'unauthenticated') {
    const from = `${location.pathname}${location.search}`;
    return <Navigate to="/login" replace state={{ from, message: sessionMessage ?? undefined }} />;
  }

  return <Outlet />;
}
