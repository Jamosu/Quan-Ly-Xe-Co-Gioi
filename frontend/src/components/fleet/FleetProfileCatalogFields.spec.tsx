import React, {useState} from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {FleetProfileCatalogFields} from './FleetProfileCatalogFields';
import {FleetCatalogAttributes} from '../../config/fleetAttributeCatalogs';

afterEach(()=>{cleanup();vi.restoreAllMocks();});
it.each(['THUÊ', 'KLH'])('locks %s at creation and does not offer retirement or another owner', ownership => {
  const changed = vi.fn();
  render(<FleetProfileCatalogFields creating items={[]} value={{ ownership }} onChange={changed} />);
  expect(screen.getByRole('textbox', { name: 'Sở hữu' })).toHaveValue(ownership);
  expect(screen.getByRole('textbox', { name: 'Sở hữu' })).toHaveAttribute('readonly');
  expect(screen.queryByRole('textbox', { name: 'Tình trạng hồ sơ' })).toBeNull();
  expect(changed).not.toHaveBeenCalled();
});

it.each([['THUÊ', 'Đang thuê'], ['KLH', 'Đang vận hành']])('offers exactly the two states of %s and retains ownership through retirement and restoration', (ownership, activeLabel) => {
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({x:20,y:20,top:20,left:20,right:340,bottom:56,width:320,height:36,toJSON:()=>({})});
  const changed = vi.fn(), items = ['KLH', 'Đang thuê', 'Loại biên'].map((name, index) => ({ id: String(index), code: String(index), name, type: 'CONTRACT_STATUS', status: 'HOAT_DONG' as const }));
  function Form() { const [value, setValue] = useState<FleetCatalogAttributes>({ ownership, work: 'Cày' }); return <FleetProfileCatalogFields items={items} value={value} onChange={next => { changed(next); setValue(next); }} />; }
  render(<Form />);
  const control = screen.getByRole('textbox', { name: 'Tình trạng hồ sơ' });
  expect(control).toHaveValue(activeLabel);
  fireEvent.click(control);
  expect(screen.queryByText(ownership === 'THUÊ' ? 'Đang vận hành' : 'Đang thuê', { exact: true })).toBeNull();
  fireEvent.click(screen.getByText('Loại biên', { exact: true }));
  expect(changed).toHaveBeenLastCalledWith({ ownership, work: 'Cày', contractStatus: 'Loại biên' });
  fireEvent.click(control); fireEvent.click(screen.getByText(activeLabel, { exact: true }));
  expect(changed).toHaveBeenLastCalledWith({ ownership, work: 'Cày', contractStatus: ownership === 'THUÊ' ? 'Đang thuê' : 'KLH' });
});
it('renders one control for old and new profiles and preserves ownership when selecting retirement',()=>{
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({x:20,y:20,top:20,left:20,right:340,bottom:56,width:320,height:36,toJSON:()=>({})});
  const changed=vi.fn(),items=[{id:'o',code:'o',type:'ASSET_OWNERSHIP',name:'KLH',status:'HOAT_DONG' as const},{id:'c',code:'c',type:'CONTRACT_STATUS',name:'Loại biên',status:'HOAT_DONG' as const}];
  function Form(){const[value,setValue]=useState<FleetCatalogAttributes>({ownership:'KLH',work:'Cày',classificationReview:'Chờ Excel'});return <FleetProfileCatalogFields items={items} value={value} onChange={next=>{changed(next);setValue(next);}}/>;}
  render(<Form/>);
  expect(screen.getAllByRole('textbox',{name:'Tình trạng hồ sơ'})).toHaveLength(1);
  expect(screen.getByRole('textbox',{name:'Sở hữu'})).toHaveValue('KLH');
  expect(screen.getByRole('textbox',{name:'Sở hữu'})).toHaveAttribute('readonly');
  expect(screen.getByRole('textbox',{name:'Tình trạng hồ sơ'})).toHaveValue('Đang vận hành');
  expect(screen.queryByRole('textbox',{name:'Tình trạng hợp đồng'})).toBeNull();expect(screen.queryByRole('textbox',{name:'Thuộc / Sở hữu'})).toBeNull();expect(changed).not.toHaveBeenCalled();
  const control=screen.getByRole('textbox',{name:'Tình trạng hồ sơ'}).closest('.relative')!;
  expect(control.querySelector('[title="Xóa lựa chọn / xóa text"]')).toBeNull();
  fireEvent.click(screen.getByRole('textbox',{name:'Tình trạng hồ sơ'}));expect(screen.queryByRole('button',{name:'Chưa xác định'})).toBeNull();fireEvent.click(screen.getByText('Loại biên',{exact:true}));
  expect(changed).toHaveBeenCalledWith({ownership:'KLH',work:'Cày',classificationReview:'Chờ Excel',contractStatus:'Loại biên'});
  expect(screen.getByRole('textbox',{name:'Tình trạng hồ sơ'})).toHaveValue('Loại biên');
});

it('keeps the existing work description and allows custom text alongside work suggestions', () => {
  const changed = vi.fn();
  const initial = { ownership: 'KLH', work: 'Phun thuốc, vận chuyển vật tư' };
  function Form() {
    const [value, setValue] = useState<FleetCatalogAttributes>(initial);
    return <FleetProfileCatalogFields items={[]} value={value} onChange={next => { changed(next); setValue(next); }} />;
  }
  render(<Form />);
  const work = screen.getByRole('combobox', { name: 'Công việc của xe' });
  expect(work).toHaveValue(initial.work);
  expect(work.tagName).toBe('INPUT');
  expect(changed).not.toHaveBeenCalled();
  fireEvent.change(work, { target: { value: 'Đào đất và vét mương cho đơn vị' } });
  expect(changed).toHaveBeenLastCalledWith({ ownership: 'KLH', work: 'Đào đất và vét mương cho đơn vị' });
  fireEvent.change(work, { target: { value: 'x'.repeat(192) } });
  expect(changed).toHaveBeenLastCalledWith({ ownership: 'KLH', work: 'x'.repeat(191) });
  fireEvent.change(work, { target: { value: '' } });
  expect(changed).toHaveBeenLastCalledWith({ ownership: 'KLH', work: '' });
  expect(screen.queryByText(/Nguồn:|DM MMTB|cột N/)).toBeNull();
});
