import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { getSessionToken } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';

interface ProtectedRouteProps {
  children?: React.ReactNode;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const location = useLocation();
  const token = getSessionToken();
  const currentUser = useAppStore((s) => s.currentUser);

  if (!token) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (currentUser?.role === 'DRIVER' && location.pathname !== '/mobile/driver') return <Navigate to="/mobile/driver" replace />;
  if (currentUser?.role !== 'DRIVER' && location.pathname === '/mobile/driver') return <Navigate to="/nhap-bao-cao-ngay/theo-cong-viec" replace />;

  return children ? <>{children}</> : null;
};
