import { isAxiosError } from 'axios';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Loader2, AlertCircle, Clock } from 'lucide-react';
import { apiClient, setSessionAuth } from '../../api/client';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { rememberAccount, rememberedAccount, restoreAccount } from './rememberedLogin';

/** Workspace THACO opens /sso/{token}; the token is exchanged once and removed from the address bar. */
export const SsoLoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { token: pathToken } = useParams();
  const setSelectedKLH = useAppStore((s) => s.setSelectedKLH);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = pathToken || new URLSearchParams(window.location.search).get('token') || '';
    window.history.replaceState(window.history.state, '', '/sso');
    if (!token) {
      setError('Thiếu token đăng nhập từ Workspace. Hãy mở lại ứng dụng từ Workspace.');
      return;
    }
    apiClient.post('/auth/sso', { token })
      .catch(async err => {
        const code = isAxiosError(err) ? err.response?.data?.error?.code : undefined;
        if (code === 'SSO_INVALID' || code === 'SSO_CONFIG') {
          const restored = await restoreAccount(token);
          if (restored) return { data: restored };
        }
        throw err;
      })
      .then((res) => {
        const data = res.data?.data || res.data;
        if (!data?.accessToken) throw new Error('Máy chủ không trả về token xác thực.');
        if (rememberedAccount() && rememberedAccount() !== String(data.user?.id)) rememberAccount();
        setSessionAuth(data.accessToken, data.user);
        setSelectedKLH(data.user?.role === 'SUPER_ADMIN' ? 'ALL' : data.user?.complexCode || 'ALL');
        navigate(data.user?.role === 'DRIVER' ? '/mobile/driver' : '/dashboard', { replace: true });
      })
      .catch((err) => {
        const code = isAxiosError(err) ? String(err.response?.data?.error?.code || '') : '';
        setStatus(code);
        if (code === 'SSO_INVALID') {
          setError('Fleet không xác minh được mã đăng nhập từ Workplace. Vui lòng liên hệ quản trị viên để kiểm tra cấu hình SSO.');
        } else if (code === 'SSO_CONFIG') {
          setError('Cấu hình đăng nhập Workplace trên Fleet chưa đầy đủ. Vui lòng liên hệ quản trị viên.');
        } else {
          setError(apiErrorMessage(err));
        }
      });
  }, [navigate, pathToken, setSelectedKLH]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-sm p-8 text-center">
        <img src="/favicon.png" alt="THACO AGRI Logo" className="w-12 h-12 mx-auto rounded-2xl object-contain" />
        {error ? (
          <>
            {status === 'SSO_PENDING'
              ? <Clock className="w-8 h-8 text-amber-600 mx-auto mt-6" aria-hidden />
              : <AlertCircle className="w-8 h-8 text-red-600 mx-auto mt-6" aria-hidden />}
            <h1 className="mt-3 text-lg font-bold text-slate-900">{status === 'SSO_PENDING' ? 'Đã gửi yêu cầu cấp tài khoản' : status === 'SSO_REJECTED' ? 'Yêu cầu cấp tài khoản bị từ chối' : status === 'SSO_INACTIVE' ? 'Tài khoản đang ngưng hoạt động' : 'Không đăng nhập được bằng Workplace'}</h1>
            <p role="alert" className="mt-2 text-sm text-slate-600">{error}</p>
            <Link to="/login" state={{ manualLogin: true }} replace className="mt-6 inline-block rounded-lg bg-[#007A33] px-4 py-2 text-sm font-semibold text-white">
              Đăng nhập bằng tài khoản Fleet
            </Link>
          </>
        ) : (
          <div role="status" className="mt-6 flex items-center justify-center gap-2 text-sm text-slate-600">
            <Loader2 className="w-5 h-5 animate-spin" aria-hidden /> Đang đăng nhập từ Workspace THACO...
          </div>
        )}
      </div>
    </div>
  );
};
