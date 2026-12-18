import { ListToolbar } from '../../components/filters/ListToolbar';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import { fleetCatalogLinks } from '../../config/fleetCatalogs';
import { canUsePath, usePermissions } from '../../store/usePermissions';

export const FleetCatalogsPage: React.FC = () => {
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  usePermissions();
  const visible = fleetCatalogLinks(canUsePath).filter((item) => item.title.toLocaleLowerCase("vi").includes(name.trim().toLocaleLowerCase("vi")) && `${item.title} ${item.description}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')));
  return <div className="catalog-directory space-y-6 pb-6">
    <h1 className="sr-only">Danh mục</h1>
    <ListToolbar
    search={<>
      <label className="relative block min-w-0"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" /><input aria-label="Tìm danh mục" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm danh mục…" className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" /></label>
    </>}
    filters={<>
      <label className="block text-xs font-semibold">Tên danh mục<input aria-label="Lọc tên danh mục" value={name} onChange={event => setName(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm" /></label>
    </>}
  />
    <div className="grid auto-rows-fr gap-3.5 md:grid-cols-2 xl:grid-cols-3">
      {visible.map(({ title, path, description, icon: Icon, color }) => <Link key={path} to={path} className="group flex h-full flex-col rounded-xl border border-b-[3px] border-slate-200 border-b-emerald-500/75 bg-white p-4 shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:border-emerald-400 hover:border-b-emerald-600 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-emerald-600">
        <div className="flex items-center justify-between"><div className={`flex h-10 w-10 items-center justify-center rounded-xl ${color}`}><Icon className="h-5 w-5" /></div><ArrowRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-600" /></div>
        <h3 className="mt-3 text-sm sm:text-base font-bold text-slate-900">{title}</h3><p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-slate-500">{description}</p>
      </Link>)}
    </div>
    {!visible.length && <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Không có danh mục phù hợp.</p>}
  </div>;
};
