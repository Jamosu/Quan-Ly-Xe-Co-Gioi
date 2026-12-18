import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, Home, SearchX } from 'lucide-react';
import { Button } from '../components/common/Button';

export const NotFoundPage: React.FC = () => {
  const location = useLocation();

  return (
    <div className="flex min-h-[55vh] items-center justify-center px-4 py-10">
      <section className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
          <SearchX className="h-7 w-7" aria-hidden="true" />
        </div>
        <p className="mt-5 text-sm font-bold uppercase tracking-[0.2em] text-emerald-700">Lỗi 404</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Không tìm thấy trang</h1>
        <p className="mt-2 text-sm text-slate-600">Đường dẫn này không tồn tại hoặc đã được thay đổi.</p>
        <code className="mt-4 inline-block max-w-full break-all rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
          {location.pathname}
        </code>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={() => window.history.back()} icon={<ArrowLeft className="h-4 w-4" />}>
            Quay lại
          </Button>
          <Link to="/dashboard">
            <Button icon={<Home className="h-4 w-4" />}>Về trang chính</Button>
          </Link>
        </div>
      </section>
    </div>
  );
};
