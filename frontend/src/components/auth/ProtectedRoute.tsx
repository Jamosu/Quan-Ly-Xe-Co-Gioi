import React from 'react';
import { Navigate } from 'react-router-dom';
import { getSessionToken } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';

interface ProtectedRouteProps {
  children?: React.ReactNode;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const token = getSessionToken();
  const currentUser = useAppStore((s) => s.currentUser);

  if (!token) {
    return <Navigate to="/login" replace />;
  }

  if (currentUser?.role === 'DRIVER') {
    return <Navigate to="/mobile/driver" replace />;
  }

  return children ? <>{children}</> : null;
};
