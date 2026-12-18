import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { CatalogItem } from '../../data/catalogData';
import { RentalFields as RentalValues, rentalDay, rentalDuration, RENTAL_STATUS_LABELS, rentalStatus } from '../../utils/fleetRental';
import { SearchableSelect } from '../common/SearchableSelect';
import { ContractorRentalHistory } from './ContractorRentalHistory';

export const RentalFields: React.FC<{ value: RentalValues; onChange?: (value: RentalValues) => void; required?: boolean; requireContractNumber?: boolean }> = ({ value, onChange, required, requireContractNumber }) => {
  const [contractors, setContractors] = useState<CatalogItem[]>([]);
  const [error, setError] = useState('');
  const editable = !!onChange;
  useEffect(() => {
    if (!editable) return;
    let active = true;
    apiClient.get('/catalogs', { params: { type: 'RENTAL_CONTRACTOR' } }).then(response => {
      if (active) { setContractors(response.data?.data ?? response.data); setError(''); }
    }).catch(() => { if (active) setError('Không tải được danh mục đơn vị cho thuê xe. Có thể nhập tên đơn vị mới.'); });
    return () => { active = false; };
  }, [editable]);
  return <fieldset className="fleet-rental-fields rounded-lg border border-slate-200 p-2 sm:p-2.5">
    <legend className="px-1.5 text-[11px] font-bold text-emerald-800">Hợp đồng thuê ngoài</legend>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="text-[11px] font-semibold text-slate-600">Số hợp đồng thuê{requireContractNumber ? ' *' : ''}<input className="mt-0.5 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs" maxLength={191} value={value.rentalContractNumber || ''} required={requireContractNumber} readOnly={!onChange} onChange={event => onChange?.({ ...value, rentalContractNumber: event.target.value })} /></label>
      <div className="fleet-contractor text-[11px] font-semibold text-slate-600">Đơn vị cho thuê xe{required ? ' *' : ''}
        {onChange ? <SearchableSelect placeholder="Chọn hoặc nhập tên đơn vị" ariaLabel="Đơn vị cho thuê xe" value={value.rentalContractor || ''} options={contractors.filter(item => item.status === 'HOAT_DONG').map(item => ({ value: item.name, label: item.name }))} emptyValue="" allowCustomInput onChange={name => onChange({ ...value, rentalContractor: name })} /> : <p className="mt-0.5 text-xs text-slate-800">{value.rentalContractor || 'Chưa bổ sung'}</p>}
      </div>
      {(['rentalStartDate', 'rentalEndDate'] as const).map(key => <label key={key} className="text-[11px] font-semibold text-slate-600">{key === 'rentalStartDate' ? 'Ngày bắt đầu thuê' : 'Ngày kết thúc thuê'}{required ? ' *' : ''}
        <input className="mt-0.5 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs" type="date" value={rentalDay(value[key])} required={required} readOnly={!onChange} min={key === 'rentalEndDate' ? rentalDay(value.rentalStartDate) : undefined} onChange={event => onChange?.({ ...value, [key]: event.target.value })} />
      </label>)}
    </div>
    {onChange && !requireContractNumber && <p className="mt-1.5 text-[10px] text-slate-500">Chọn hoặc nhập bên cho thuê. Bên mới được thêm vào danh mục khi lưu.</p>}
    {error && <p role="alert" className="mt-1.5 text-[10px] text-rose-700">{error}</p>}
    <p className="mt-1.5 text-[10px] text-slate-600">
      {onChange && requireContractNumber && "Bên cho thuê mới sẽ được thêm khi lưu. "}
      {value.rentalStartDate && value.rentalEndDate && rentalDay(value.rentalEndDate) < rentalDay(value.rentalStartDate)
        ? <span className="text-rose-700">Ngày kết thúc thuê không được trước ngày bắt đầu.</span>
        : rentalStatus(value) === "MISSING_DATES" ? "Chưa có thời hạn" : <>Thời hạn {rentalDuration(value)} · {RENTAL_STATUS_LABELS[rentalStatus(value)]}</>}
    </p>
    <ContractorRentalHistory initiallyOpen={!requireContractNumber} name={value.rentalContractor || ''} />
  </fieldset>;
};
