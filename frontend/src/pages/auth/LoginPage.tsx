import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Lock,
  UserPlus,
  User,
  Shield,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowRight,
  Loader2,
  Tractor,
  Truck,
  Gauge,
  Fuel,
  Wrench,
  MapPin,
  Activity,
  CheckCircle2,
  BookOpen,
  HelpCircle,
} from 'lucide-react';
import { apiClient, setSessionAuth } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { Modal } from '../../components/common/Modal';
import { COMMON_SYSTEM_ERRORS } from '../../utils/errorCatalog';
import { apiErrorMessage } from '../../api/apiError';

interface QuickLoginAccount {
  label: string;
  username: string;
  title: string;
  icon: 'shield' | 'user' | 'truck';
}

const QUICK_LOGIN_ACCOUNTS: QuickLoginAccount[] = [
  {
    label: 'Admin',
    username: 'admin',
    title: 'Đăng nhập tài khoản Admin mẫu (admin)',
    icon: 'shield',
  },
  {
    label: 'Quản lý phần mềm',
    username: 'quanly.toanhe',
    title: 'Đăng nhập tài khoản quản lý phần mềm (quanly.toanhe)',
    icon: 'user',
  },
  {
    label: 'A01 · Lãnh đạo KLH',
    username: 'a01.km',
    title: 'Đăng nhập A01 - Ban lãnh đạo KLH Koun Mom (a01.km)',
    icon: 'user',
  },
  {
    label: 'A02 · GĐ Ban Cơ giới',
    username: 'a02.km',
    title: 'Đăng nhập A02 - Giám đốc Ban Cơ giới Koun Mom (a02.km)',
    icon: 'user',
  },
  {
    label: 'A03 · CV Ban Cơ giới',
    username: 'a03.km',
    title: 'Đăng nhập A03 - Chuyên viên Ban Cơ giới Koun Mom (a03.km)',
    icon: 'user',
  },
  {
    label: 'A04 · TCG XN DP1',
    username: 'a04.km',
    title: 'Đăng nhập A04 - Trưởng cơ giới XN Chuối DP1 (a04.km)',
    icon: 'user',
  },
  {
    label: 'A05 · Kế hoạch XN DP1',
    username: 'a05.km',
    title: 'Đăng nhập A05 - Kế hoạch XN Chuối DP1 (a05.km)',
    icon: 'user',
  },
  {
    label: 'Tài xế',
    username: 'taixe.km',
    title: 'Đăng nhập tài khoản Tài xế KLH Koun Mom (taixe.km)',
    icon: 'truck',
  },
];

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const setSelectedKLH = useAppStore((s) => s.setSelectedKLH);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [errorFilter, setErrorFilter] = useState('');
  const redirectUrl = (location.state as any)?.from?.pathname || '/dashboard';

  const performLogin = async (loginUser: string, loginPass: string) => {
    setLoading(true);
    setErrorMessage('');

    try {
      const res = await apiClient.post('/auth/login', {
        username: loginUser.trim(),
        password: loginPass,
      });

      const data = res.data?.data || res.data;
      if (!data?.accessToken) {
        throw new Error('Máy chủ không trả về token xác thực.');
      }

      setSessionAuth(data.accessToken, data.user);
      setSelectedKLH(data.user?.role === 'SUPER_ADMIN' ? 'ALL' : data.user?.complexCode || 'ALL');

      if (data.user?.role === 'DRIVER') window.location.assign('/nhat-ky-tai-xe.html');
      else navigate(redirectUrl, { replace: true });
    } catch (error) {
      setErrorMessage(apiErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setErrorMessage('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
      return;
    }
    performLogin(username, password);
  };

  return (
    <div className="login-page min-h-screen w-full flex flex-col lg:flex-row bg-white select-none font-sans">
      {/* Left Full-Height Banner Column */}
      <div className="login-intro lg:w-[54%] xl:w-[58%] min-h-[420px] lg:min-h-screen flex flex-col justify-between p-8 sm:p-12 lg:p-16 relative bg-gradient-to-b from-[#f8fafc] via-[#f1f5f9]/70 to-emerald-50/50 border-b lg:border-b-0 lg:border-r border-slate-200/80 overflow-hidden">
        
        {/* Top Branding Area */}
        <div className="relative z-10">
          <div className="flex items-center gap-3.5">
            <img
              src="/favicon.png"
              alt="THACO AGRI Logo"
              className="w-12 h-12 rounded-2xl shadow-md object-contain shrink-0"
            />
            <div>
              <div className="font-extrabold text-xl sm:text-2xl text-[#007A33] tracking-tight leading-none">
                THACO AGRI
              </div>
              <div className="text-xs sm:text-sm font-semibold text-slate-500 mt-1 tracking-tight">
                Hệ thống Quản lý Xe Cơ Giới & MMTB
              </div>
            </div>
          </div>

          {/* Large Bold Slogan */}
          <h1 className="mt-8 lg:mt-12 text-3xl sm:text-4xl lg:text-5xl font-black text-[#0f1d40] tracking-tight leading-[1.15]">
            LÀM VIỆC NHANH HƠN.
            <br />
            QUẢN LÝ HIỆU QUẢ HƠN.
          </h1>
          <p className="mt-3 text-xs sm:text-sm text-slate-500 max-w-md leading-relaxed font-medium">
            Quản lý tập trung Xe/MMTB, phân bổ, giám sát GPS và theo dõi tình trạng tài sản.
          </p>

          {/* Functional Pillars / Capabilities (No data records) */}
          <div className="mt-6 flex flex-wrap gap-2 sm:gap-2.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-2xs">
              <Tractor className="w-3.5 h-3.5 text-emerald-600" />
              <span>Xe & Nông cụ</span>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-2xs">
              <MapPin className="w-3.5 h-3.5 text-blue-600" />
              <span>Giám sát hành trình</span>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-2xs">
              <Activity className="w-3.5 h-3.5 text-amber-600" />
              <span>Phân bổ & Điều chuyển</span>
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-2xs">
              <Wrench className="w-3.5 h-3.5 text-slate-600" />
              <span>Bảo dưỡng kỹ thuật</span>
            </div>
          </div>
        </div>

        {/* Bottom Mint Curved Wave Pattern & Vehicle UI Visual Illustration (No system data) */}
        <div className="relative mt-8 sm:mt-12 h-60 sm:h-72 lg:h-80 w-full flex items-end justify-center overflow-hidden rounded-3xl">
          {/* Mint Green Striped Waves Background */}
          <svg
            className="absolute inset-0 w-full h-full text-[#d2f0df]"
            viewBox="0 0 500 240"
            preserveAspectRatio="none"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <pattern
                id="mint-stripes-full"
                width="24"
                height="24"
                patternTransform="rotate(25 0 0)"
                patternUnits="userSpaceOnUse"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="24"
                  stroke="#bbf0cf"
                  strokeWidth="10"
                />
              </pattern>
            </defs>
            {/* Curved hill / wave */}
            <path
              d="M-30 240 C120 120, 320 110, 530 150 L530 240 Z"
              fill="url(#mint-stripes-full)"
              opacity="0.85"
            />
            <path
              d="M-30 240 C140 150, 360 140, 530 180 L530 240 Z"
              fill="#d8f4e2"
              opacity="0.65"
            />
          </svg>

          {/* Stylized Vehicle Management Visual UI Mockup (Concept Art, No specific records) */}
          <div className="relative z-10 flex items-end justify-center pb-5 sm:pb-7 w-full max-w-md px-4 transform hover:scale-[1.02] transition-transform duration-300">
            {/* Back Card: Fleet Operations Blueprint */}
            <div className="w-56 sm:w-68 bg-white/90 backdrop-blur-md rounded-2xl shadow-lg border border-slate-200/80 -rotate-6 transform -mr-20 mb-4 sm:mb-6 p-4 flex flex-col justify-between">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span className="text-[11px] font-bold text-slate-700">Quản lý cơ giới</span>
                </div>
                <Truck className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <div className="pt-2 space-y-1.5">
                <div className="h-2 w-3/4 rounded-full bg-slate-200/80" />
                <div className="h-2 w-1/2 rounded-full bg-emerald-100" />
              </div>
            </div>

            {/* Front Main Card: Sleek Vehicle Control Interface (Dark Slate & Emerald) */}
            <div className="w-68 sm:w-80 bg-[#1e293b] rounded-2xl shadow-2xl border border-slate-700/80 p-4 sm:p-5 relative overflow-hidden text-white flex flex-col justify-between">
              {/* Header */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-700/60">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                    <Tractor className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white tracking-wide">Quản lý Xe & Thiết bị</div>
                    <div className="text-[10px] text-slate-400">Fleet Control Portal</div>
                  </div>
                </div>
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400/50" />
              </div>

              {/* Graphical Visual Elements representing vehicle domains */}
              <div className="py-3 grid grid-cols-3 gap-2">
                <div className="p-2 rounded-xl bg-slate-800/80 border border-slate-700/50 text-center">
                  <Tractor className="w-4 h-4 mx-auto text-emerald-400 mb-1" />
                  <span className="text-[10px] font-medium text-slate-300 block">Máy nông nghiệp</span>
                </div>
                <div className="p-2 rounded-xl bg-slate-800/80 border border-slate-700/50 text-center">
                  <Truck className="w-4 h-4 mx-auto text-blue-400 mb-1" />
                  <span className="text-[10px] font-medium text-slate-300 block">Xe vận tải</span>
                </div>
                <div className="p-2 rounded-xl bg-slate-800/80 border border-slate-700/50 text-center">
                  <Wrench className="w-4 h-4 mx-auto text-amber-400 mb-1" />
                  <span className="text-[10px] font-medium text-slate-300 block">Bảo dưỡng BTSC</span>
                </div>
              </div>

              {/* Status Bar */}
              <div className="pt-2 border-t border-slate-700/60 flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-1.5 text-slate-400">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Sẵn sàng kết nối vận hành</span>
                </div>
                <div className="w-12 h-1.5 rounded-full bg-emerald-500/40 overflow-hidden">
                  <div className="w-full h-full bg-emerald-400 rounded-full" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Login Form Column (Full Height) */}
      <div className="lg:w-[46%] xl:w-[42%] min-h-screen flex flex-col justify-between p-6 sm:p-10 lg:p-14 xl:p-16 bg-white overflow-y-auto">
        <div className="w-full max-w-md mx-auto my-auto py-6 sm:py-10">
          {/* Header */}
          <div>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#0f1d40] tracking-tight">
              Đăng nhập
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-2">
              Sử dụng tài khoản được cấp để truy cập hệ thống.
            </p>
          </div>

          {errorMessage && (
            <div className="mt-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-medium space-y-1.5 animate-in fade-in">
              <div className="flex items-center justify-between gap-2 border-b border-rose-200/80 pb-1.5">
                <div className="flex items-center gap-2 font-bold text-rose-900">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>Chưa đăng nhập được</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowErrorModal(true)}
                  className="text-[11px] underline text-rose-700 hover:text-rose-900 font-semibold cursor-pointer shrink-0"
                >
                  Bảng tra cứu lỗi
                </button>
              </div>
              <p role="alert" className="text-xs text-rose-700">{errorMessage}</p>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="mt-6 sm:mt-8 space-y-4 sm:space-y-5">
            {/* Username Input */}
            <div className="space-y-1.5">
              <label className="block text-xs sm:text-sm font-bold text-slate-800">
                Tài khoản
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                  <UserPlus className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Nhập tên đăng nhập (VD: admin, long.ct)"
                  className="w-full bg-[#f0f4f9] hover:bg-[#e9eff6] focus:bg-white text-slate-800 pl-11 pr-4 py-3 sm:py-3.5 rounded-xl text-xs sm:text-sm font-medium outline-none focus:ring-2 focus:ring-[#007A33]/30 border border-transparent focus:border-[#007A33] transition-all placeholder:text-slate-400"
                />
              </div>
            </div>

            {/* Password Input */}
            <div className="space-y-1.5">
              <label className="block text-xs sm:text-sm font-bold text-slate-800">
                Mật khẩu
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full bg-[#f0f4f9] hover:bg-[#e9eff6] focus:bg-white text-slate-800 pl-11 pr-11 py-3 sm:py-3.5 rounded-xl text-xs sm:text-sm font-medium outline-none focus:ring-2 focus:ring-[#007A33]/30 border border-transparent focus:border-[#007A33] transition-all placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-4 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember Me & Forgot Password */}
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded text-[#007A33] focus:ring-[#007A33] border-slate-300"
                />
                <span className="text-xs sm:text-sm font-medium text-slate-600">
                  Ghi nhớ đăng nhập
                </span>
              </label>

              <button
                type="button"
                onClick={() =>
                  alert('Vui lòng liên hệ Ban Chuyển Đổi Số THACO AGRI để được hỗ trợ cấp lại mật khẩu.')
                }
                className="text-xs sm:text-sm font-bold text-[#007A33] hover:underline cursor-pointer"
              >
                Quên mật khẩu?
              </button>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-[#007A33] hover:bg-[#00662a] active:scale-[0.99] text-white font-bold py-3.5 sm:py-4 rounded-xl text-sm sm:text-base transition-all duration-200 shadow-md shadow-emerald-900/15 cursor-pointer flex items-center justify-center gap-2 mt-3 disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang đăng nhập...</span>
                </>
              ) : (
                <span>Đăng nhập</span>
              )}
            </button>
          </form>

          {/* Divider "hoặc" */}
          <div className="relative flex py-5 sm:py-6 items-center">
            <div className="flex-grow border-t border-slate-200"></div>
            <span className="flex-shrink mx-3 text-xs text-slate-400 uppercase tracking-wider">
              hoặc
            </span>
            <div className="flex-grow border-t border-slate-200"></div>
          </div>

          {/* Quick login accounts */}
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2 mb-4">
            {QUICK_LOGIN_ACCOUNTS.map((account) => {
              const Icon =
                account.icon === 'shield'
                  ? Shield
                  : account.icon === 'truck'
                    ? Truck
                    : User;
              return (
                <button
                  key={account.username}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setUsername(account.username);
                    setPassword('Thaco@123');
                    void performLogin(account.username, 'Thaco@123');
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 text-center"
                  title={account.title}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0 text-[#007A33]" />
                  <span className="truncate">{account.label}</span>
                </button>
              );
            })}
          </div>

          {/* Support Box & Error Catalog Quick Link */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs sm:text-sm text-slate-600 leading-relaxed flex items-center justify-between gap-3">
            <div>
              <span className="font-bold text-slate-800">Cần hỗ trợ?</span> Liên hệ Ban Chuyển Đổi Số THACO AGRI để được cấp quyền truy cập.
            </div>
            <button
              type="button"
              onClick={() => setShowErrorModal(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 shadow-xs shrink-0 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5 text-primary" />
              <span>Tra cứu mã lỗi</span>
            </button>
          </div>
        </div>

        {/* Footer Copyright */}
        <div className="text-center text-xs text-slate-400 mt-6 pt-4 border-t border-slate-100">
          © 2025 THACO AGRI. All rights reserved.
        </div>
      </div>

      {/* Error Catalog Modal */}
      <Modal
        isOpen={showErrorModal}
        onClose={() => setShowErrorModal(false)}
        title="Danh mục mã lỗi hệ thống THACO AGRI Fleet"
        subtitle="Mạng, đăng nhập và máy chủ"
        size="2xl"
      >
        <div className="space-y-4">
          <div className="relative">
            <input
              type="text"
              value={errorFilter}
              onChange={(e) => setErrorFilter(e.target.value)}
              placeholder="Tìm kiếm theo mã lỗi (ERR_NETWORK, 401, 500...) hoặc tên lỗi..."
              className="h-10 w-full rounded-xl border border-slate-200 px-3.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          <div className="overflow-x-auto max-h-[460px] rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-100 sticky top-0 font-bold text-slate-700">
                <tr>
                  <th className="px-3 py-2.5 text-left w-32">Mã lỗi</th>
                  <th className="px-3 py-2.5 text-left w-44">Tên lỗi</th>
                  <th className="px-3 py-2.5 text-left">Nguyên nhân</th>
                  <th className="px-3 py-2.5 text-left">Cách khắc phục</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {COMMON_SYSTEM_ERRORS.filter((err) => {
                  if (!errorFilter.trim()) return true;
                  const term = errorFilter.trim().toLowerCase();
                  return (
                    err.code.toLowerCase().includes(term) ||
                    err.name.toLowerCase().includes(term) ||
                    err.cause.toLowerCase().includes(term)
                  );
                }).map((err) => (
                  <tr key={err.code} className="hover:bg-slate-50 transition-colors">
                    <td className="px-3 py-2.5 font-mono font-bold text-rose-700 whitespace-nowrap align-top">
                      <span className="inline-block px-2 py-0.5 rounded bg-rose-50 border border-rose-200">
                        {err.code}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 align-top">
                      {err.name}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 leading-relaxed align-top">
                      {err.cause}
                    </td>
                    <td className="px-3 py-2.5 text-slate-800 font-medium leading-relaxed align-top">
                      {err.remedy}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

    </div>
  );
};

export default LoginPage;
