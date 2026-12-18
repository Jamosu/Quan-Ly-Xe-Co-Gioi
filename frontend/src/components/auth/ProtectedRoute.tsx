import React, { lazy } from 'react';
import { Navigate, useMatch, useNavigate } from 'react-router-dom';
import { apiClient, clearSessionAuth, getSessionToken } from '../../api/client';
import { Button } from '../common/Button';
import { useAppStore } from '../../store/useAppStore';

const DashboardPage = lazy(() => import('../../pages/dashboard/DashboardPage'));

interface ProtectedRouteProps {
  children?: React.ReactNode;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const dashboard = useMatch('/dashboard');
  const navigate = useNavigate();
  const token = getSessionToken();
  const currentUser = useAppStore((s) => s.currentUser);

  if (!token) {
    return <Navigate to="/login" replace />;
  }

  if (currentUser?.role === 'DRIVER') {
    if (!dashboard) return <Navigate to="/mobile/driver" replace />;

    const signOut = async () => {
      await apiClient.post('/auth/logout', {}, { timeout: 3000 }).catch(() => undefined);
      clearSessionAuth();
      navigate('/login', { replace: true });
    };

    return (
      <main className="mx-auto w-full max-w-[1680px] space-y-4 p-4 sm:p-8">
        <section className="rounded-xl border bg-white p-5">
          <h1 className="text-xl font-bold">Dashboard</h1>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <a className="font-semibold text-primary underline" href="/nhat-ky-tai-xe.html">Mở nhật ký tài xế</a>
            <Button variant="outline" onClick={signOut}>Đăng xuất</Button>
          </div>
        </section>
        <DashboardPage />
      </main>
    );
  }

  return children ? <>{children}</> : null;
};
