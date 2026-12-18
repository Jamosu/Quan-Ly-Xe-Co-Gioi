import * as XLSX from 'xlsx';
import { beforeEach, expect, it, vi } from 'vitest';
import { apiClient, apiService } from '../api/client';
import { schedulingApi } from '../api/scheduling';
import { readExcelFile, strictExcelDate, worksheetRows } from './excelFile';
import { buildFleetAssetTemplate, styledFleetAssetWorkbook, fleetAssetWorkbook, readFleetAssetFile } from './fleetAssetExcel';
import { AssetImportRow, previewFleetAssetImport, previewUnifiedFleetAssetImport, saveFleetAssetRows } from './fleetAssetPreview';
import { compareReportRows, comparisonWorkbook, readReportComparison } from './fleetReportComparison';
import { fleetReportWorkbook, reportExcelData } from './fleetReportExcel';
import { FleetReport, FleetReportRow } from '../api/fleetReportApi';
import { usePermissions } from '../store/usePermissions';
import { useAppStore } from '../store/useAppStore';
import { driverManagementApi } from '../api/driverManagementApi';
import { fleetTransfersApi } from '../api/fleetTransfersApi';

vi.mock('../api/client', () => ({ apiClient: { get: vi.fn() }, apiService: { getVehicles: vi.fn(), getAllImplements: vi.fn(), createVehicle: vi.fn(), createImplement: vi.fn() } }));
vi.mock('../api/scheduling', () => ({ schedulingApi: { locations: vi.fn() } }));
vi.mock('../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn() } }));
vi.mock('../api/fleetTransfersApi', async original => ({ ...await original<typeof import('../api/fleetTransfersApi')>(), fleetTransfersApi: { create: vi.fn() } }));
const type = { id: 1, code: 'MDA', name: 'Máy đào', category: 'XE_XUC', assetGroup: 'MAY_CONG_TRINH', active: true } as any;
const category = { code: 'DAN_CAY', name: 'Dàn cày', status: 'HOAT_DONG', metadataJson: { assetGroup: 'THIET_BI_PHU_TRO' } } as any;
const source = { 'MÃ XE/MMTB': '0001', 'TÊN XE/MMTB': 'Máy đào', 'MÃ CHỦNG LOẠI': 'MDA', 'MÃ NHÓM': 'MAY_CONG_TRINH', 'KHU LIÊN HỢP': 'KOUN_MOM', 'GIỜ MÁY': 0, 'ODO KM': 0 };
const workbook = (rows: Record<string, unknown>[], name = 'Xe_MMTB') => { const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), name); return book; };
const templateBook = async (...args: Parameters<typeof buildFleetAssetTemplate>) => { const {book} = await buildFleetAssetTemplate(...args); return XLSX.read(await book.xlsx.writeBuffer(),{type:'buffer'}); };
const fileFromBook = (book: XLSX.WorkBook, name = 'data.xlsx') => { const file = new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], name); Object.defineProperty(file, 'arrayBuffer', { value: async () => XLSX.write(book, { type: 'array', bookType: 'xlsx' }) }); return file; };
it('receives new descriptive references and years with suggestions, retaining the source without blocking', async () => {
  const get = vi.mocked(apiClient.get).getMockImplementation()!;
  vi.mocked(apiClient.get).mockImplementation(async (url, config: any) => {
    if (config?.params?.type === 'VEHICLE_ORIGIN') return { data: { data: [{ name: 'TRUNG QUỐC', code: 'CN', status: 'HOAT_DONG' }] } } as any;
    return get(url, config);
  });
  const [row] = await previewFleetAssetImport(fileFromBook(workbook([{ ...source, 'NHÃN HIỆU': 'Hãng mới', 'MODEL': 'Model mới', 'XUẤT XỨ': 'Trhung Quuoc', 'NĂM SẢN XUẤT': 2027, 'NĂM NHẬP': 2028 }])), 'VEHICLE', 'KOUN_MOM', [type], [], 'KLH', false, true);
  expect(row.state).toBe('ready');
  expect(row.fieldErrors).toEqual({});
  expect(row.fieldWarnings?.origin.join(' ')).toContain('TRUNG QUỐC');
  expect(row.payload).toMatchObject({ manufacturer: 'Hãng mới', modelName: 'Model mới', origin: 'Trhung Quuoc', manufactureYear: 2027, catalogAttributes: { receivedYear: '2028' }, receiptSource: { origin: 'Trhung Quuoc' } });
  await saveFleetAssetRows([row], new Set([row.id]), () => {});
  expect(apiService.createVehicle).toHaveBeenCalledWith(expect.objectContaining({ receiptSource: expect.any(Object) }), true);
});
it('receipt checks duplicate MMTB codes only and keeps protected unit and classification checks', async () => {
  vi.mocked(apiService.getVehicles).mockResolvedValue([{ internalCode: 'OLD', licensePlate: '51A-12345', frameNumber: 'F1' }] as any);
  const [ready, duplicate, wrongUnit, wrongType] = await previewFleetAssetImport(fileFromBook(workbook([
    { ...source, 'BIỂN SỐ': '51A-12345', 'SỐ KHUNG': 'F1', 'NĂM SẢN XUẤT': -1 },
    { ...source, 'MÃ XE/MMTB': 'OLD' },
    { ...source, 'MÃ XE/MMTB': 'NEW2', 'ĐƠN VỊ SỬ DỤNG': 'Không có' },
    { ...source, 'MÃ XE/MMTB': 'NEW3', 'MÃ CHỦNG LOẠI': 'Không có' },
  ])), 'VEHICLE', 'KOUN_MOM', [type], [], 'KLH', false, true);
  expect(ready.state).toBe('ready');
  expect(ready.payload).not.toHaveProperty('manufactureYear');
  expect(ready.payload.receiptSource).toMatchObject({ manufactureYear: -1 });
  expect(duplicate).toMatchObject({ state: 'duplicate', fieldErrors: { code: expect.any(Array) } });
  expect(wrongUnit).toMatchObject({ state: 'invalid', fieldErrors: { assignedUnitCode: expect.any(Array) } });
  expect(wrongType).toMatchObject({ state: 'invalid', fieldErrors: { category: expect.any(Array) } });
});
it('attaches reception errors to their own source fields and leaves correct identifiers alone', async () => {
  const rows = await previewFleetAssetImport(fileFromBook(workbook([{ ...source, 'NĂM SẢN XUẤT': -1, 'ĐƠN VỊ SỬ DỤNG': 'KHONG_CO', 'SĐT': '0900' }])), 'VEHICLE', 'KOUN_MOM', [type], [], 'KLH');
  expect(rows[0].state).toBe('invalid');
  expect(rows[0].fieldErrors?.manufactureYear[0]).toContain('Năm sản xuất');
  expect(rows[0].fieldErrors?.assignedUnitCode[0]).toContain('Đơn vị sử dụng');
  expect(rows[0].fieldErrors?.code).toBeUndefined();
  expect(rows[0].fieldErrors?.managerPhone).toBeUndefined();
  expect(rows[0].original?.['NĂM SẢN XUẤT']).toBe(-1);
});
beforeEach(() => { vi.clearAllMocks(); useAppStore.setState({currentUser: {id:1, role:'SUPER_ADMIN', username:'admin', fullName:'Admin'}}); vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{id:10, code:'DV10', name:'Đơn vị 10', status:'ACTIVE', level:'TEAM', complexCode:'KOUN_MOM', managerName:'Người nhận'}] as any); vi.mocked(apiClient.get).mockImplementation(async (_url, config:any) => ({data:{data: config?.params?.type === 'COMPLEX' ? [{ code: 'KOUN_MOM', name: 'Khu liên hợp Koun Mom', status: 'HOAT_DONG' }] : config?.params?.type === 'VEHICLE_GROUP' ? ['MAY_CONG_TRINH','THIET_BI_PHU_TRO','TAI_SAN_KHAC','CUSTOM'].map(code=>({code,status:'HOAT_DONG'})) : config?.params?.type === 'RENTAL_CONTRACTOR' ? [{name:'Nhà thầu A',code:'NT-001',status:'HOAT_DONG'}] : []}}) as any); vi.mocked(apiService.getVehicles).mockResolvedValue([]); vi.mocked(apiService.getAllImplements).mockResolvedValue({ items: [], total: 0 } as any); vi.mocked(apiService.createVehicle).mockResolvedValue({} as any); vi.mocked(apiService.createImplement).mockResolvedValue({} as any); });

it.each(['MÃ XE/MMTB','Mã tài sản (Bravo)','BIỂN SỐ','SỐ KHUNG','SỐ MÁY'])('blocks duplicate %s in a file while permitting duplicate names',async field=>{
  const input=[{...source,'MÃ XE/MMTB':'NEW1',[field]:'VALUE01'},{...source,'MÃ XE/MMTB':'NEW2',[field]:'value01'}];
  const rows=await previewUnifiedFleetAssetImport(fileFromBook(workbook(input)),'KOUN_MOM',[type],[],'KLH');
  expect(rows.map(row=>row.state)).toEqual(['duplicate','duplicate']);
  await saveFleetAssetRows(rows,new Set(rows.map(row=>row.id)),()=>{});
  expect(apiService.createVehicle).not.toHaveBeenCalled();
});

it('suggests successive codes from a unique series by existing name and skips codes already used or entered', async () => {
  const existing = { name: 'Máy đào', vehicleTypeCode: 'MDA', assetGroup: 'MAY_CONG_TRINH', complexCode: 'KOUN_MOM', catalogAttributes: { ownership: 'KLH' } };
  vi.mocked(apiService.getVehicles).mockResolvedValue([
    { ...existing, internalCode: 'CHT-MĐA-002' }, { ...existing, internalCode: 'CHT-MĐA-004' },
    { ...existing, name: 'Máy khác', internalCode: 'CHT-MĐA-010' },
    { ...existing, catalogAttributes: { ownership: 'THUÊ' }, internalCode: 'TNA-MĐA-002' },
  ] as any);
  const input = [{ ...source, 'MÃ XE/MMTB': 'CHT-MĐA-011' }, ...Array.from({ length: 2 }, () => ({ 'MÃ XE/MMTB': '', 'TÊN XE/MMTB': '  MÁY ĐÀO  ' }))];
  const rows = await previewUnifiedFleetAssetImport(fileFromBook(workbook(input)), 'ALL', [type], [], 'KLH');
  expect(rows.map(row => [row.code, row.state])).toEqual([['CHT-MĐA-011', 'ready'], ['CHT-MĐA-001', 'ready'], ['CHT-MĐA-003', 'ready']]);
  expect(rows[1].codeHint).toContain('2 hồ sơ cùng tên');
});

it('leaves a missing code unresolved when the name matches multiple series', async () => {
  const existing = { name: 'Máy đào', vehicleTypeCode: 'MDA', assetGroup: 'MAY_CONG_TRINH', complexCode: 'KOUN_MOM', catalogAttributes: { ownership: 'KLH' } };
  vi.mocked(apiService.getVehicles).mockResolvedValue([{ ...existing, internalCode: 'CHT-MĐA-002' }, { ...existing, internalCode: 'XD1-MĐA-003' }] as any);
  const [row] = await previewUnifiedFleetAssetImport(fileFromBook(workbook([{ ...source, 'MÃ XE/MMTB': '' }])), 'ALL', [type], [], 'KLH');
  expect(row).toMatchObject({ code: '', state: 'invalid', codeHint: expect.stringContaining('2 hồ sơ cùng tên') });
});
it('imports a unit and one quota atomically without a transfer or hand-entered HR',async()=>{
  const [row]=await previewFleetAssetImport(fileFromBook(workbook([{...source,'ĐƠN VỊ SỬ DỤNG':'DV000010','Định mức theo giờ (Lít/h)':12.5}])),'VEHICLE','KOUN_MOM',[type],[],'KLH');
  expect(row).toMatchObject({state:'ready',payload:{initialUnitId:10,catalogAttributes:{fuelQuotaHour:'12.5'}}});
  expect(row.allocation).toBeUndefined();
  await saveFleetAssetRows([row],new Set([row.id]),()=>{});
  expect(apiService.createVehicle).toHaveBeenCalledWith(expect.objectContaining({initialUnitId:10}),true);
  expect(fleetTransfersApi.create).not.toHaveBeenCalled();
  expect(row.payload).not.toHaveProperty('managerPhone');
  expect(row.payload).not.toHaveProperty('initialUnitDate');
});
it.each([0,12.5])('marks both quota cells as invalid when both are supplied, including %s', async hour => {
 const [row]=await previewFleetAssetImport(fileFromBook(workbook([{...source,'Định mức theo giờ (Lít/h)':hour,'Định mức theo km (Lít/km)':0.35}])),'VEHICLE','KOUN_MOM',[type],[],'KLH');
 expect(row.state).toBe('invalid');
 expect(row.fieldErrors?.fuelQuotaHour?.[0]).toContain('một định mức');
 expect(row.fieldErrors?.fuelQuotaKm?.[0]).toContain('một định mức');
});
it('matches catalog variants uniquely, suggests typos and scopes models to the selected brand',async()=>{
  const get=vi.mocked(apiClient.get).getMockImplementation()!;
  vi.mocked(apiClient.get).mockImplementation(async(url,config:any)=>{
    if(url==='/vehicles/manufacturers/list')return {data:{data:[{id:1,name:'KOBELCO'}]}} as any;
    if(url==='/vehicles/models/list')return {data:{data:[{id:2,name:'SK200',manufacturerId:1},{id:3,name:'SK999',manufacturerId:9}]}} as any;
    if(config?.params?.type==='VEHICLE_ORIGIN')return {data:{data:[{name:'TRUNG QUỐC',code:'CN',status:'HOAT_DONG'}]}} as any;
    return get(url,config);
  });
  const [valid,typo,wrongBrand]=await previewFleetAssetImport(fileFromBook(workbook([
    {...source,'MÃ XE/MMTB':'V1','NHÃN HIỆU':'kobelco','MODEL':'sk200','XUẤT XỨ':'trungquoc'},
    {...source,'MÃ XE/MMTB':'V2','XUẤT XỨ':'Trhung Quuoc'},
    {...source,'MÃ XE/MMTB':'V3','NHÃN HIỆU':'KOBELCO','MODEL':'SK999'},
  ])),'VEHICLE','KOUN_MOM',[type],[],'KLH');
  expect(valid).toMatchObject({state:'ready',payload:{manufacturer:'KOBELCO',modelName:'SK200',origin:'TRUNG QUỐC'}});
  expect(typo).toMatchObject({state:'invalid',message:expect.stringContaining('TRUNG QUỐC')});
  expect(wrongBrand).toMatchObject({state:'invalid',message:expect.stringContaining('Model')});
});
it('exports readable columns and previews both asset kinds by catalog name', async () => {
  const rows = [
    { assetType: 'VEHICLE', code: '0001', name: 'Máy đào', group: 'MAY_CONG_TRINH', typeName: 'Máy đào', complex: 'KOUN_MOM', hours: 0, km: 0, inspectionExpiryDate: '2026-10-14T18:00:00Z', phone: '00123', frame: '000007', status: 'Đang chờ vận hành', vehicle: { rawStatus: 'CHO_PHAN_CONG', purchaseCondition: 'Mua mới' } },
    { assetType: 'IMPLEMENT', code: 'NC01', name: 'Dàn cày', group: 'THIET_BI_PHU_TRO', typeName: 'Dàn cày', complex: 'KOUN_MOM', implement: { status: 'IN_DEPOT', technicalCondition: 'GOOD', standardPurpose: 'Đơn vị: XN 1 · Hãng: THACO · Tình trạng mua: ĐQSD', catalogAttributes: { work: 'Cày đất' } } },
  ] as any;
  const groupNames: Record<string, string> = { MAY_CONG_TRINH: 'Máy công trình', THIET_BI_PHU_TRO: 'Thiết bị gắn/kéo theo xe' };
  vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { data: Object.entries(groupNames).map(([code, name]) => ({ code, name, status: 'HOAT_DONG' })) } } as any);
  const book = fleetAssetWorkbook(rows, code => groupNames[code]);
  const exported = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets.Xe_MMTB);
  const [headers] = XLSX.utils.sheet_to_json<string[]>(book.Sheets.Xe_MMTB, { header: 1 });
  for (const header of ['MÃ TRẠNG THÁI', 'MÃ TÌNH TRẠNG KỸ THUẬT', 'MÃ NHÓM', 'MÃ CHỦNG LOẠI', 'TÌNH TRẠNG KHI TIẾP NHẬN', 'TÌNH TRẠNG XE', 'CÔNG NĂNG']) {
    expect(headers).not.toContain(header);
  }
  expect(exported[0]).toMatchObject({ 'NHÓM DANH MỤC': 'Máy công trình', 'LOẠI XE/MMTB': 'Máy đào', 'TRẠNG THÁI': 'Đang chờ vận hành' });
  expect(exported[1]['CÔNG VIỆC CỦA XE']).toBe('Cày đất');
  const file = fileFromBook(book);
  expect((await readFleetAssetFile(file, 'VEHICLE'))[0].source).toMatchObject({ code: '0001', managerPhone: '00123', frameNumber: '000007', totalMachineHours: 0, odoKm: 0, typeLabel: 'Máy đào', inspectionExpiryDate: '15/10/2026' });
  const preview = await previewFleetAssetImport(file, 'IMPLEMENT', 'KOUN_MOM', [type], [category]);
  expect(preview.map(row => row.state)).toEqual(['other', 'ready']);
  expect(preview[1].payload).toMatchObject({ code: 'NC01', status: 'CHO_PHAN_CONG', category: 'DAN_CAY', assetGroup: 'THIET_BI_PHU_TRO', catalogAttributes: { work: 'Cày đất' } });
  expect(apiService.createVehicle).not.toHaveBeenCalled(); expect(apiService.createImplement).not.toHaveBeenCalled();
});
it('requires an explicit type code when multiple active types share the exported name and group', async () => {
  const types = [type, { ...type, id: 2, code: 'MDA2' }];
  const names = { 'MÃ XE/MMTB': 'X1', 'TÊN XE/MMTB': 'Máy đào mới', 'LOẠI XE/MMTB': 'Máy đào', 'NHÓM DANH MỤC': 'MAY_CONG_TRINH', 'KHU LIÊN HỢP': 'KOUN_MOM' };
  const file = fileFromBook(workbook([names, { ...names, 'MÃ XE/MMTB': 'X2', 'MÃ CHỦNG LOẠI': 'MDA2' }]));
  const [ambiguous, explicit] = await previewFleetAssetImport(file, 'VEHICLE', 'KOUN_MOM', types, []);
  expect(ambiguous.state).toBe('invalid');
  expect(explicit).toMatchObject({ state: 'ready', payload: { vehicleTypeId: 2 } });
});
it('groups the display statuses in the fleet export', () => {
  const statuses = ['Tại bãi / Trong kho', 'Tạm dừng', 'Đang bảo dưỡng', 'Hao mòn / Cần bảo dưỡng', 'Đang sửa chữa', 'Hư hỏng', 'Hư hỏng / Cần sửa chữa', 'Đang gắn xe'];
  const book = fleetAssetWorkbook(statuses.map(status => ({ status })) as any, code => code);
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets.Xe_MMTB);
  expect(rows.map(row => row['TRẠNG THÁI'])).toEqual([
    'Đang chờ vận hành', 'Tạm dừng', 'Bảo dưỡng / Cần bảo dưỡng', 'Bảo dưỡng / Cần bảo dưỡng',
    'Hư hỏng / Cần sửa chữa', 'Hư hỏng / Cần sửa chữa', 'Hư hỏng / Cần sửa chữa', 'Đang gắn xe',
  ]);
});
it.each([['ACTIVE', 'Chưa tạm dừng'], ['PAUSED', 'Tạm dừng thuê']] as const)('exports rental state %s as a readable label and reads it back', async (state, label) => {
  const book = fleetAssetWorkbook([{ ...source, assetType: 'VEHICLE', code: 'V1', name: 'Xe', group: 'MAY_CONG_TRINH', typeCode: 'MDA', complex: 'KOUN_MOM', rentalState: state }] as any, code => code, 'THUÊ');
  const [row] = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets.Xe_MMTB);
  expect(row['TRẠNG THÁI THUÊ']).toBe(label);
  expect((await readFleetAssetFile(fileFromBook(book), 'VEHICLE'))[0].source.rentalState).toBe(state);
});
it.each([
  ['Lít/h', 12.5, 'L_PER_HOUR', 12.5], ['Lit/H', 12.5, 'L_PER_HOUR', 12.5], ['Lít/giờ', 12.5, 'L_PER_HOUR', 12.5],
  ['Lít/km', 0.35, 'L_PER_KM', 35], ['l/km', 0.29, 'L_PER_KM', 29], ['Lít / km', 0, 'L_PER_KM', 0],
  ['Lít/100km', 35, 'L_PER_KM', 35], ['Lít/ha', 8, 'L_PER_HA', 8],
  ['L_PER_HOUR', 12.5, 'L_PER_HOUR', 12.5], ['L_PER_KM', 35, 'L_PER_KM', 35], ['L_PER_HA', 8, 'L_PER_HA', 8],
])('imports readable fuel unit %s without changing its physical quota', async (label, rate, unit, expectedRate) => {
  const [row] = await previewFleetAssetImport(fileFromBook(workbook([{ ...source, 'Định mức dầu chuẩn': rate, 'Đơn vị định mức dầu': label }])), 'VEHICLE', 'KOUN_MOM', [type], []);
  expect(row.state).toBe('ready');
  expect(row.payload.fuelQuotaUnit).toBe(unit);
  expect(row.payload.fuelQuotaRate).toBeCloseTo(Number(expectedRate), 10);
  expect(row.original?.['Đơn vị định mức dầu']).toBe(label);
  await saveFleetAssetRows([row], new Set([row.id]), () => {});
  expect(apiService.createVehicle).toHaveBeenCalledWith(expect.objectContaining({ fuelQuotaUnit: unit, fuelQuotaRate: row.payload.fuelQuotaRate }), true);
});
it('rejects unknown fuel units and invalid converted rates instead of guessing', async () => {
  const rows = await previewFleetAssetImport(fileFromBook(workbook([
    { ...source, 'MÃ XE/MMTB': 'INVALID-UNIT', 'Định mức dầu chuẩn': 1, 'Đơn vị định mức dầu': 'Gallon/mile' },
    { ...source, 'MÃ XE/MMTB': 'INVALID-RATE', 'Định mức dầu chuẩn': -0.3, 'Đơn vị định mức dầu': 'Lít/km' },
    { ...source, 'MÃ XE/MMTB': 'MISSING-RATE', 'Đơn vị định mức dầu': 'Lít/km' },
  ])), 'VEHICLE', 'KOUN_MOM', [type], []);
  expect(rows.map(row => row.state)).toEqual(['invalid', 'invalid', 'ready']);
  expect(rows[2].payload).not.toHaveProperty('fuelQuotaRate');
  expect(apiService.createVehicle).not.toHaveBeenCalled();
});
it.each(['VEHICLE', 'IMPLEMENT'] as const)('validates fuel and meter catalogs and saves them as attributes for %s', async kind => {
  const originalGet = vi.mocked(apiClient.get).getMockImplementation()!;
  vi.mocked(apiClient.get).mockImplementation(async (url, config:any) => ['FUEL_TYPE', 'METER_STATUS'].includes(config?.params?.type)
    ? { data: { data: [{ name: config.params.type === 'FUEL_TYPE' ? 'Dầu' : 'Bình thường', status: 'HOAT_DONG' }] } } as any : originalGet(url, config));
  const base = kind === 'VEHICLE' ? source : { ...source, 'MÃ CHỦNG LOẠI': 'DAN_CAY', 'MÃ NHÓM': 'THIET_BI_PHU_TRO' };
  const rows = await previewFleetAssetImport(fileFromBook(workbook([
    { ...base, 'Loại nhiên liệu': 'dầu', 'Tình trạng đồng hồ': 'bình thường' },
    { ...base, 'MÃ XE/MMTB': 'INVALID-FUEL', 'Loại nhiên liệu': 'Chưa có' },
    { ...base, 'MÃ XE/MMTB': 'INVALID-METER', 'Tình trạng đồng hồ': 'Chưa có' },
  ])), kind, 'KOUN_MOM', [type], [category]);
  expect(rows.map(row => row.state)).toEqual(['ready', 'invalid', 'invalid']);
  expect(rows[0].payload.catalogAttributes).toMatchObject({ ownership: 'KLH', fuelType: 'Dầu', meterStatus: 'Bình thường' });
  expect(rows[0].payload).not.toHaveProperty('fuelType');
  expect(rows[0].payload).not.toHaveProperty('meterStatus');
});
it('allows the same asset name under different codes and blocks repeated or existing codes', async () => {
  vi.mocked(apiService.getVehicles).mockResolvedValue([{ internalCode: 'EXISTING-01', plateNumber: '' }] as any);
  const rows = await previewUnifiedFleetAssetImport(fileFromBook(workbook([
    { ...source, 'MÃ XE/MMTB': 'NAME-01' }, { ...source, 'MÃ XE/MMTB': 'NAME-02' },
    { ...source, 'MÃ XE/MMTB': 'DUP-01' }, { ...source, 'MÃ XE/MMTB': ' dup-01 ' },
    { ...source, 'MÃ XE/MMTB': 'existing-01' },
  ])), 'KOUN_MOM', [type], [], 'KLH');
  expect(rows.map(row => row.state)).toEqual(['ready', 'ready', 'duplicate', 'duplicate', 'duplicate']);
  await saveFleetAssetRows(rows, new Set(rows.map(row => row.id)), () => {});
  expect(apiService.createVehicle).toHaveBeenCalledTimes(2);
  expect(apiService.createVehicle).toHaveBeenNthCalledWith(1, expect.objectContaining({ code: 'NAME-01', name: 'Máy đào' }), true);
  expect(apiService.createVehicle).toHaveBeenNthCalledWith(2, expect.objectContaining({ code: 'NAME-02', name: 'Máy đào' }), true);
  expect(fleetTransfersApi.create).not.toHaveBeenCalled();
});
it('rejects duplicate Bravo codes in the file and existing vehicle/equipment records while allowing duplicate names', async () => {
  vi.mocked(apiService.getVehicles).mockResolvedValue([{ internalCode: 'EXISTING', bravoCode: 'BR-OLD', assetCode: 'BR-LEGACY' }] as any);
  vi.mocked(apiService.getAllImplements).mockResolvedValue({ items: [{ code: 'OLD-IM', standardPurpose: 'Mã tài sản (Bravo): BR-IM' }] } as any);
  const input = [
    ['UNIQUE-1', 'BR-1'], ['UNIQUE-2', 'BR-2'], ['DUP-1', 'BR-DUP'], ['DUP-2', ' br-dup '],
    ['DB-VEHICLE', 'br-legacy'], ['DB-IMPLEMENT', 'BR-IM'], ['NO-BRAVO', ''],
  ].map(([code, bravo]) => ({ ...source, 'MÃ XE/MMTB': code, 'Mã tài sản (Bravo)': bravo }));
  const rows = await previewUnifiedFleetAssetImport(fileFromBook(workbook(input)), 'KOUN_MOM', [type], [], 'KLH');
  expect(rows.map(row => row.state)).toEqual(['ready', 'ready', 'duplicate', 'duplicate', 'duplicate', 'duplicate', 'ready']);
  expect(rows[2].message).toContain('Mã Bravo');
  await saveFleetAssetRows(rows, new Set(rows.map(row => row.id)), () => {});
  expect(apiService.createVehicle).toHaveBeenCalledTimes(3);
  expect(apiService.createVehicle).toHaveBeenNthCalledWith(1, expect.objectContaining({ name: 'Máy đào', bravoCode: 'BR-1', assetCode: 'BR-1' }), true);
});
it('rechecks Bravo codes before saving if an identifier appears after preview', async () => {
  const [row] = await previewFleetAssetImport(fileFromBook(workbook([{ ...source, 'Mã tài sản (Bravo)': 'BR-NEW' }])), 'VEHICLE', 'KOUN_MOM', [type], []);
  expect(row.state).toBe('ready');
  vi.mocked(apiService.getVehicles).mockResolvedValue([{ internalCode: 'OTHER', bravoCode: 'br-new' }] as any);
  const progress = vi.fn();
  await saveFleetAssetRows([row], new Set([row.id]), progress);
  expect(progress).toHaveBeenCalledWith(expect.objectContaining({ state: 'duplicate', message: expect.stringContaining('Bravo') }));
  expect(apiService.createVehicle).not.toHaveBeenCalled();
});
it('requires and round-trips the contract number for new rental imports', async () => {
  const data = { ...source, 'THUỘC': 'THUÊ', 'NHÀ THẦU CHO THUÊ': 'Nhà thầu A', 'NGÀY BẮT ĐẦU THUÊ': '2026-10-01', 'NGÀY KẾT THÚC THUÊ': '2026-12-31' };
  const invalid = await previewFleetAssetImport(fileFromBook(workbook([data])), 'VEHICLE', 'ALL', [type], [category]);
  expect(invalid[0]).toMatchObject({ state: 'invalid', message: expect.stringContaining('số hợp đồng') });
  const valid = await previewFleetAssetImport(fileFromBook(workbook([{ ...data, 'SỐ HỢP ĐỒNG THUÊ': '000-HD-01' }])), 'VEHICLE', 'ALL', [type], [category]);
  expect(valid[0]).toMatchObject({ state: 'ready', payload: { rentalContractNumber: '000-HD-01', rentalContractor: 'Nhà thầu A' } });
  const book = fleetAssetWorkbook([{ assetType: 'VEHICLE', code: 'X', rentalContractNumber: '000-HD-01', rentalContractor: 'Đơn vị A' }] as any, code => code);
  expect(XLSX.utils.sheet_to_json(book.Sheets.Xe_MMTB)[0]).toMatchObject({ 'SỐ HỢP ĐỒNG THUÊ': '000-HD-01', 'ĐƠN VỊ CHO THUÊ XE': 'Đơn vị A' });
  expect((await readFleetAssetFile(fileFromBook(book), 'VEHICLE'))[0].source).toMatchObject({ rentalContractor: 'Đơn vị A', rentalContractNumber: '000-HD-01' });
});

it.each([
  ['Mua mới', 'Mua mới 100%', undefined],
  ['Đã qua sử dụng', 'ĐQSD', '2'],
] as const)('imports the canonical %s condition against a legacy catalog', async (condition, legacy, usedYears) => {
  const originalGet = vi.mocked(apiClient.get).getMockImplementation()!;
  vi.mocked(apiClient.get).mockImplementation(async (url, config: any) => config?.params?.type === 'PURCHASE_CONDITION' ? { data: { data: [{ name: legacy, status: 'HOAT_DONG' }] } } as any : originalGet(url, config));
  const file = workbook([{ ...source, 'Tình trạng khi tiếp nhận': condition, 'Năm nhập': '2025', 'Số năm đã sử dụng khi nhập': usedYears || '' }]);
  const [row] = await previewFleetAssetImport(fileFromBook(file), 'VEHICLE', 'ALL', [type], []);
  expect(row).toMatchObject({ state: 'ready', payload: { purchaseCondition: legacy } });
});

it('exports the asset identifier and receipt year, and requires a receipt condition when importing that year', async () => {
  const row = { assetType: 'VEHICLE', code: 'RECEPTION-1', name: 'Máy đào', group: 'MAY_CONG_TRINH', typeName: 'Máy đào', complex: 'KOUN_MOM', bravoCode: 'ATT-A23-0034', assetCode: 'ATT-A23-0034', year: 2020, vehicle: { purchaseCondition: 'MUA MỚI', catalogAttributes: { receivedYear: '2021' } } } as any;
  const book = fleetAssetWorkbook([row], code => code);
  const headers = XLSX.utils.sheet_to_json<string[]>(book.Sheets.Xe_MMTB, { header: 1 })[0];
  expect(headers).toContain('MÃ TÀI SẢN (BRAVO)'); expect(headers).not.toContain('MÃ TÀI SẢN'); expect(headers).not.toContain('MÃ BRAVO');
  const preview = await previewFleetAssetImport(fileFromBook(book), 'VEHICLE', 'ALL', [type], [category]);
  expect(preview[0]).toMatchObject({
    state: 'invalid', message: expect.stringContaining('Chọn Mua mới 100% hoặc Đã qua sử dụng'),
    source: { bravoCode: 'ATT-A23-0034', receivedYear: '2021' },
  });
  const conflicting = fleetAssetWorkbook([{ ...row, assetCode: 'OTHER' }], code => code);
  const invalid = await previewFleetAssetImport(fileFromBook(conflicting), 'VEHICLE', 'ALL', [type], [category]);
  expect(invalid[0]).toMatchObject({ state: 'invalid', message: expect.stringContaining('cần đối chiếu') });
  const badYear = await previewFleetAssetImport(fileFromBook(workbook([{ ...source, 'NĂM SẢN XUẤT': 2021, 'NĂM BẮT ĐẦU SỬ DỤNG': 2020 }])), 'VEHICLE', 'ALL', [type], [category]);
  expect(badYear[0]).toMatchObject({ state: 'invalid', message: expect.stringContaining('trước năm sản xuất') });
});

it('exports simultaneous deadline warnings separately from the operating status', () => {
  const book = fleetAssetWorkbook([{ assetType: 'VEHICLE', group: 'XE_VAN_TAI_CONG_VU', code: 'XE-1', status: 'Chờ phân công', ownership: 'THUÊ', rentalStartDate: '1999-01-01', rentalEndDate: '2000-01-01', inspectionExpiryDate: '2000-01-01', vehicle: { maintenanceAlertTier: 'AMBER', conditionStatus: 'Hỏng bơm thủy lực' } }] as any, code => code);
  expect(XLSX.utils.sheet_to_json(book.Sheets.Xe_MMTB)[0]).toMatchObject({
    'TRẠNG THÁI': 'Chờ phân công',
    'GHI NHẬN KỸ THUẬT': 'Hỏng bơm thủy lực',
    'CẢNH BÁO HẠN': 'Hợp đồng thuê: Hết hạn; Bảo dưỡng: Sắp đến hạn; Kiểm định: Đến / Quá hạn',
  });
});
it('keeps formatted numeric identifiers and rejects duplicate column names', async () => {
  const book = workbook([source]); book.Sheets.Xe_MMTB.A2 = { t: 'n', v: 1, z: '0000' };
  expect(worksheetRows((await readExcelFile(fileFromBook(book))).Sheets.Xe_MMTB)[0].values['MÃ XE/MMTB']).toBe('0001');
  const sheet = XLSX.utils.aoa_to_sheet([['Mã', ' mã '], ['A', 'B']]);
  expect(() => worksheetRows(sheet)).toThrow('trùng');
});
it('reads older templates and reports conflicting aliases on their row', async () => {
  const file = fileFromBook(workbook([{ ...source, 'NHÀ THẦU CHO THUÊ': 'Nhà thầu A', 'ĐƠN VỊ CHO THUÊ XE': '' }]));
  expect((await readFleetAssetFile(file, 'VEHICLE'))[0].source.rentalContractor).toBe('Nhà thầu A');
  const conflicting = await readFleetAssetFile(fileFromBook(workbook([{ ...source, 'NHÀ THẦU CHO THUÊ': 'Nhà thầu A', 'ĐƠN VỊ CHO THUÊ XE': 'Nhà thầu B' }])), 'VEHICLE');
  expect(conflicting[0].parseFieldErrors.rentalContractor[0]).toContain('có giá trị khác nhau');
});
it('downloads a blank template with real catalog codes and accepts its headers', async () => {
  const book = await templateBook('VEHICLE', [type], [category]);
  expect(XLSX.utils.sheet_to_json(book.Sheets.Danh_Muc_Chuan)).toContainEqual(expect.objectContaining({ 'Mã chủng loại': 'MDA' }));
  expect(await readFleetAssetFile(fileFromBook(book), 'VEHICLE')).toEqual([]);
  const header = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.Ho_So_Xe, { header: 1 })[0];
  book.Sheets.Ho_So_Xe = XLSX.utils.aoa_to_sheet([header, header.map(value => ({ 'MÃ XE/MMTB': '0002', 'Tên phương tiện (*)': 'Máy đào', 'Nhóm tài sản (*)': 'MAY_CONG_TRINH', 'Chủng loại xe (*)': 'MDA', 'Khu liên hợp (*)': 'KOUN_MOM' } as Record<string, string>)[String(value)] || '')]);
  expect((await previewFleetAssetImport(fileFromBook(book), 'VEHICLE', 'KOUN_MOM', [type], [category]))[0].state).toBe('ready');
});
it.each(['KLH','THUÊ'] as const)('formats a usable %s template with plain catalog labels and two separate fuel rates', async ownership => {
  const references = {
    MANUFACTURER: [{id:1,name:'KOBELCO'}],
    MODEL: [{id:2,name:'SK200',manufacturerId:1}],
    COMPLEX: [{code:'KOUN_MOM',name:'Koun Mom'}],
    RENTAL_CONTRACTOR: [{code:'NT-001',name:'Nhà thầu A'}],
    PURCHASE_CONDITION: ['Mua mới 100%', 'Đã qua sử dụng (ĐQSD)', 'ĐQSD', 'MUA MỚI', 'MỚI', 'ATT-A23-0034'].map(name => ({name})),
  };
  const existing = ['CHT-MĐA-001', 'CHT-MĐA-002'].map(code => ({ code, name: 'Máy đào', complex: 'KOUN_MOM', typeName: 'Máy đào' }));
  const {book,filename}=await buildFleetAssetTemplate('ALL',[type],[],ownership,[{code:'MAY_CONG_TRINH',name:'Máy công trình',status:'HOAT_DONG'}] as any,[],references,existing);
  const sheet=book.getWorksheet('Xe_MMTB')!;
  const headers=(sheet.getRow(1).values as string[]).slice(1);
  expect(headers.slice(0,8)).toEqual(['TÊN XE/MMTB (*)','MÃ XE/MMTB','MÃ CUỐI ĐÃ CẤP (THAM KHẢO)','GIẢI THÍCH MÃ GỢI Ý','MÃ NHÓM (*)','MÃ CHỦNG LOẠI (*)','KHU LIÊN HỢP (*)','THUỘC']);
  expect(headers).not.toContain('Phân loại phụ');
  expect(sheet.getCell('A2').dataValidation.formulae?.[0]).toContain('Ten_Hien_Co');
  expect((book.getWorksheet('Ten_Hien_Co')?.getRow(2).values as unknown[]).slice(0,7)).toEqual([, 'Máy đào', 2, 'CHT-MĐA-002', 'CHT-MĐA-', 53, 3]);
  expect(book.getWorksheet('Ma_Hien_Co')?.getCell('B3').value).toBe('CHT-MĐA-002');
  expect(headers).toEqual(expect.arrayContaining(['Định mức theo giờ (Lít/h)','Định mức theo km (Lít/km)']));
  expect(headers.includes('SỐ HỢP ĐỒNG THUÊ')).toBe(ownership==='THUÊ');
  expect(book.getWorksheet('Don_Vi_Cho_Thue')!==undefined).toBe(ownership==='THUÊ');
  expect(JSON.stringify(book.worksheets.map(sheet=>sheet.getSheetValues()))).not.toMatch(/8 ký tự|REF_|ATT-A23-0034|Mã liên kết gốc/);
  expect(book.getWorksheet('Hang_San_Xuat')!.getRow(1).values).toEqual([,'Hãng sản xuất']);
  const conditions = book.getWorksheet('Tinh_Trang_Tiep_Nhan')!;
  expect(conditions.rowCount).toBe(3);
  expect(conditions.getColumn(1).values).toEqual([, 'Tình trạng khi tiếp nhận', 'Mua mới', 'Đã qua sử dụng']);
  expect(book.getWorksheet('Model')!.getRow(2).values).toEqual([,'SK200','KOBELCO']);
  expect(book.getWorksheet('Nhom_Xe')!.getCell('A2').value).toBe('MAY_CONG_TRINH');
  expect(sheet.views[0]).toMatchObject({state:'frozen',xSplit:2,ySplit:1});
  expect(sheet.getCell('A2').numFmt).toBe('@');
  expect(sheet.getCell(2,headers.indexOf('Định mức theo km (Lít/km)')+1).numFmt).toBe('0.########');
  const modelColumn=headers.indexOf('Model xe')+1;
  expect(sheet.getCell(2,modelColumn).dataValidation.formulae?.[0]).toContain("'Model'");
  expect(sheet.getCell(51,modelColumn).dataValidation.formulae?.[0]).toMatch(/\$[A-Z]+51/);
  expect(sheet.getCell('A1').fill).toMatchObject({fgColor:{argb:'FF12523D'}});
  expect(filename.endsWith('_Xe_Thue.xlsx')).toBe(ownership==='THUÊ');
  const file=fileFromBook(XLSX.read(await book.xlsx.writeBuffer(),{type:'buffer'}));
  expect(await readFleetAssetFile(file,'VEHICLE')).toEqual([]);
});
it.each(['VEHICLE', 'IMPLEMENT'] as const)('puts current group and type codes first in the %s template without treating the guide as import data', async kind => {
  const groups = [{ code: 'MAY_CONG_TRINH', name: 'Máy công trình hiện hành', status: 'HOAT_DONG' }, { code: 'THIET_BI_PHU_TRO', name: 'Nông cụ hiện hành', status: 'HOAT_DONG' }, { code: 'OLD', name: 'Nhóm ngưng', status: 'TAM_DUNG' }] as any;
  const book = await templateBook(kind, [type, { ...type, code: 'INACTIVE', active: false }], [category], 'THUÊ', groups);
  expect(book.SheetNames[0]).toBe('Huong_Dan');
  const groupsInBook = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.Nhom_Xe,{header:1});
  const typesInBook = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets.Danh_Muc_Chuan,{header:1});
  expect(groupsInBook).toContainEqual(['MAY_CONG_TRINH','Máy công trình hiện hành']);
  expect(typesInBook).toContainEqual(kind === 'VEHICLE' ? ['MDA','Máy đào','MAY_CONG_TRINH','Máy công trình hiện hành'] : ['DAN_CAY','Dàn cày','THIET_BI_PHU_TRO','Nông cụ hiện hành']);
  expect(JSON.stringify([groupsInBook,typesInBook])).not.toMatch(/Nhóm ngưng|INACTIVE/);
  expect(book.SheetNames[1]).toBe(kind === 'VEHICLE' ? 'Ho_So_Xe' : 'Thiet_Bi_Nong_Cu');
  expect(await readFleetAssetFile(fileFromBook(book), kind)).toEqual([]);
});
it.each(['VEHICLE', 'IMPLEMENT'] as const)('roundtrips the %s rental template with one contractor column and defaults ownership without allocation', async kind => {
  const book = await templateBook(kind, [type], [category], 'THUÊ');
  const sheetName = kind === 'VEHICLE' ? 'Ho_So_Xe' : 'Thiet_Bi_Nong_Cu';
  const headers = XLSX.utils.sheet_to_json<string[]>(book.Sheets[sheetName], { header: 1 })[0];
  expect(headers.filter(header => /CHO THUÊ/.test(header))).toEqual(['ĐƠN VỊ CHO THUÊ XE']);
  const data: Record<string, string> = { 'MÃ XE/MMTB': 'RENT-01', 'Tên phương tiện (*)': 'Xe thuê', 'Nhóm tài sản (*)': 'MAY_CONG_TRINH', 'Chủng loại xe (*)': 'MDA', 'Mã nông cụ / Thiết bị (*)': 'RENT-01', 'Tên nông cụ / Thiết bị (*)': 'Nông cụ thuê', 'Nhóm nông cụ (*)': 'DAN_CAY', 'Khu liên hợp (*)': 'KOUN_MOM', 'SỐ HỢP ĐỒNG THUÊ': 'HD-01', 'ĐƠN VỊ CHO THUÊ XE': 'Nhà thầu A', 'NGÀY BẮT ĐẦU THUÊ': '2026-10-01', 'NGÀY KẾT THÚC THUÊ': '2026-12-31' };
  book.Sheets[sheetName] = XLSX.utils.aoa_to_sheet([headers, headers.map(header => data[header] || '')]);
  const [row] = await previewFleetAssetImport(fileFromBook(book), kind, 'KOUN_MOM', [type], [category], 'THUÊ');
  expect(row).toMatchObject({ state: 'ready', payload: { catalogAttributes: { ownership: 'THUÊ' }, rentalContractor: 'Nhà thầu A', rentalContractNumber: 'HD-01' } });
  expect(row.payload).not.toHaveProperty('assignedUnitCode');
  expect(row.payload).not.toHaveProperty('managementUnitId');
  await saveFleetAssetRows([row], new Set([row.id]), () => {});
  expect(fleetTransfersApi.create).not.toHaveBeenCalled();
});
it.each(['VEHICLE', 'IMPLEMENT'] as const)('creates a new %s without requiring allocation or creating a transfer', async kind => {
  useAppStore.setState({ currentUser: { id: 1, role: 'DISPATCHER', application: 'FLEET', permissionGroupId: 2 } as any });
  const input = kind === 'VEHICLE' ? source : { ...source, 'MÃ CHỦNG LOẠI': 'DAN_CAY', 'MÃ NHÓM': 'THIET_BI_PHU_TRO' };
  const [row] = await previewFleetAssetImport(fileFromBook(workbook([input])), kind, 'KOUN_MOM', [type], [category], 'KLH');
  expect(row.state).toBe('ready');
  expect(row.allocation).toBeUndefined();
  const progress = vi.fn();
  const previous = usePermissions.getState();
  try {
    usePermissions.setState({ userId: '1', access: { groupId: 2, isActive: true, screens: [], actions: {}, permissions: { fleet: ['view'] } } });
    await expect(saveFleetAssetRows([row], new Set([row.id]), progress)).rejects.toThrow('Không có quyền Nhập Excel');
    usePermissions.setState({ access: { ...usePermissions.getState().access!, permissions: { fleet: ['view', 'import'] } } });
    await saveFleetAssetRows([row], new Set([row.id]), progress);
  } finally { usePermissions.setState(previous); }
  const create = kind === 'VEHICLE' ? apiService.createVehicle : apiService.createImplement;
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ code: '0001' }), true);
  for (const field of ['managementUnitId', 'assignedUnitCode', 'managerName', 'managerPhone', 'allocationDate']) expect(vi.mocked(create).mock.calls[0][0]).not.toHaveProperty(field);
  expect(driverManagementApi.getUnits).not.toHaveBeenCalled();
  expect(fleetTransfersApi.create).not.toHaveBeenCalled();
  expect(progress).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'created', message: 'Đã tạo hồ sơ mới, chưa phân bổ.' }));
});
it.each(['VEHICLE', 'IMPLEMENT', 'ALL'] as const)('defaults ownership only on populated rows in the %s downloaded template', async kind => {
    for (const ownership of ['KLH', 'THUÊ'] as const) {
      const book = await templateBook(kind, [type], [category], ownership);
      const sheet = book.Sheets[kind === 'ALL' ? 'Xe_MMTB' : kind === 'VEHICLE' ? 'Ho_So_Xe' : 'Thiet_Bi_Nong_Cu'];
      const headers = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 })[0];
      const ownershipIndex = headers.indexOf('THUỘC');
      const nameIndex = headers.findIndex(header => /TÊN XE|Tên phương tiện|Tên nông cụ/.test(header));
      for (const row of [2, 51]) {
        const cell = sheet[XLSX.utils.encode_cell({ r: row - 1, c: ownershipIndex })];
        expect(cell.f).toBe(`IF($${XLSX.utils.encode_col(nameIndex)}${row}<>"","${ownership}","")`);
        expect(cell.v).toBe('');
      }
      expect(await readFleetAssetFile(fileFromBook(book), kind === 'IMPLEMENT' ? kind : 'VEHICLE')).toEqual([]);
    }
});
it('rejects ownership from the other menu and requires contract fields for default rentals', async () => {
  const [rental] = await previewFleetAssetImport(fileFromBook(workbook([source])), 'VEHICLE', 'KOUN_MOM', [type], [], 'THUÊ');
  expect(rental).toMatchObject({ state: 'invalid', message: expect.stringContaining('số hợp đồng') });
  const [wrongMenu] = await previewFleetAssetImport(fileFromBook(workbook([{ ...source, 'THUỘC': 'THUÊ' }])), 'VEHICLE', 'KOUN_MOM', [type], [], 'KLH');
  expect(wrongMenu).toMatchObject({ state: 'invalid', message: expect.stringContaining('khác menu') });
});
it.each(['VEHICLE', 'IMPLEMENT'] as const)('resolves the %s unit, personnel and date from each Excel row', async kind => {
  const base = kind === 'VEHICLE' ? source : { ...source, 'MÃ CHỦNG LOẠI': 'DAN_CAY', 'MÃ NHÓM': 'THIET_BI_PHU_TRO' };
  const rows = await previewFleetAssetImport(fileFromBook(workbook([{ ...base, 'ĐƠN VỊ SỬ DỤNG': 'DV10', 'NHÂN SỰ QUẢN LÝ': 'Người nhận', 'NGÀY PHÂN BỔ': '29/10/2026' }])), kind, 'KOUN_MOM', [type], [category], 'KLH');
  expect(rows[0]).toMatchObject({state:'ready', allocation:{toUnitId:10, managerName:'Người nhận', receiverPerson:'Người nhận', requestedDate:'2026-10-29'}});
  expect(rows[0].payload).not.toHaveProperty('assignedUnitCode');
});
it('rejects unknown units, mismatched personnel and missing allocation dates from Excel', async () => {
  const base = { ...source, 'ĐƠN VỊ SỬ DỤNG':'DV10', 'NHÂN SỰ QUẢN LÝ':'Người nhận', 'NGÀY PHÂN BỔ':'2026-10-29' };
  const rows = await previewFleetAssetImport(fileFromBook(workbook([
    {...base, 'MÃ XE/MMTB':'ERR1', 'ĐƠN VỊ SỬ DỤNG':'SNOUL-UNIT'},
    {...base, 'MÃ XE/MMTB':'ERR2', 'NHÂN SỰ QUẢN LÝ':'Sai nhân sự'},
    {...base, 'MÃ XE/MMTB':'ERR3', 'NGÀY PHÂN BỔ':''},
  ])), 'VEHICLE', 'KOUN_MOM', [type], []);
  expect(rows.map(row => row.state)).toEqual(['invalid','invalid','invalid']);
  expect(apiService.createVehicle).not.toHaveBeenCalled();
});

const allocation = { toUnitId: 10, requestedDate: '2026-10-29', receiverPerson: 'Người nhận', reason: 'Nhập hồ sơ từ file' };
const allocationUnit = { id: 10, code: 'DV10', name: 'Đơn vị 10', status: 'ACTIVE', level: 'TEAM', complexCode: 'KOUN_MOM', managerName: 'Người nhận' };
it.each(['VEHICLE', 'IMPLEMENT'] as const)('allocates a new %s through the existing transfer API only when explicitly selected', async kind => {
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([allocationUnit] as any);
  vi.mocked(apiService.createVehicle).mockResolvedValue({ id: 'V51' } as any);
  vi.mocked(apiService.createImplement).mockResolvedValue({ id: 51 });
  vi.mocked(fleetTransfersApi.create).mockResolvedValue({ stage: 'COMPLETED' } as any);
  const input = kind === 'VEHICLE' ? source : { ...source, 'MÃ CHỦNG LOẠI': 'DAN_CAY', 'MÃ NHÓM': 'THIET_BI_PHU_TRO' };
  const rows = await previewFleetAssetImport(fileFromBook(workbook([input])), kind, 'KOUN_MOM', [type], [category]);
  rows[0].allocation = { ...allocation, managerName: 'Người nhận' };
  const progress = vi.fn();
  await saveFleetAssetRows(rows, new Set([2]), progress, () => true);
  expect(fleetTransfersApi.create).toHaveBeenCalledWith({ ...allocation, managerName: 'Người nhận', assetType: kind, assetId: 51 });
  expect(progress).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'created', message: expect.stringContaining('đề xuất phân bổ') }));
});
it('blocks invalid units, cross-complex allocation and invalid dates before creating any profile', async () => {
  const rows = await previewFleetAssetImport(fileFromBook(workbook([source])), 'VEHICLE', 'KOUN_MOM', [type], []);
  for (const unit of [{ ...allocationUnit, status: 'INACTIVE' }, { ...allocationUnit, complexCode: 'SNOUL' }]) {
    vi.mocked(driverManagementApi.getUnits).mockResolvedValue([unit] as any);
    rows[0].allocation = { ...allocation, managerName: 'Người nhận' };
    await expect(saveFleetAssetRows(rows, new Set([2]), () => {}, () => true)).rejects.toThrow('Đơn vị hoặc nhân sự');
  }
  rows[0].allocation = { ...allocation, requestedDate: '2026-02-30' };
  await expect(saveFleetAssetRows(rows, new Set([2]), () => {}, () => true)).rejects.toThrow('không hợp lệ');
  expect(apiService.createVehicle).not.toHaveBeenCalled();
});
it('preserves a created profile after an ambiguous allocation error and never creates or allocates it again on retry', async () => {
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([allocationUnit] as any);
  vi.mocked(apiService.createVehicle).mockResolvedValue({ id: 'V51' } as any);
  vi.mocked(fleetTransfersApi.create).mockRejectedValue(new Error('Mất kết nối'));
  const rows = await previewFleetAssetImport(fileFromBook(workbook([source, { ...source, 'MÃ XE/MMTB': 'NEW-2' }])), 'VEHICLE', 'KOUN_MOM', [type], []);
  rows.forEach(row => {row.allocation = { ...allocation, managerName: 'Người nhận' };});
  const results: AssetImportRow[] = [];
  await saveFleetAssetRows(rows, new Set([2, 3]), row => results.push(row), () => true);
  expect(results.map(row => row.state)).toEqual(['unallocated', 'ready']);
  expect(results[0].message).toContain('không nhập lại');
  await saveFleetAssetRows([results[0]], new Set([2]), () => {}, () => true);
  expect(apiService.createVehicle).toHaveBeenCalledTimes(1);
  expect(fleetTransfersApi.create).toHaveBeenCalledTimes(1);
});
it('previews duplicates, malformed values, inactive references and scope errors before any write', async () => {
  vi.mocked(apiService.getVehicles).mockResolvedValue([{ internalCode: '0001', plateNumber: '70C' }] as any);
  const file = fileFromBook(workbook([source, { ...source, 'MÃ XE/MMTB': '0002', 'GIỜ MÁY': -1, 'HẠN KIỂM ĐỊNH': '31/02/2026' }, { ...source, 'MÃ XE/MMTB': '0003', 'MÃ CHỦNG LOẠI': 'NOPE' }, { ...source, 'MÃ XE/MMTB': '0004', 'KHU LIÊN HỢP': 'SNOUL' }, { ...source, 'MÃ XE/MMTB': '0005' }, { ...source, 'MÃ XE/MMTB': '0005' }]));
  const result = await previewFleetAssetImport(file, 'VEHICLE', 'KOUN_MOM', [type], [category]);
  expect(result.map(row => row.state)).toEqual(['duplicate', 'invalid', 'invalid', 'invalid', 'duplicate', 'duplicate']);
  expect(result[1].message).toContain('Ngày không tồn tại');
  expect(apiService.createVehicle).not.toHaveBeenCalled();
});
it('rejects plate duplicates, missing fields and invalid implement enums', async () => {
  vi.mocked(apiService.getVehicles).mockResolvedValue([{ internalCode: 'EXIST', plateNumber: '70C' }] as any);
  const result = await previewFleetAssetImport(fileFromBook(workbook([{ ...source, 'BIỂN SỐ': '70C' }, { ...source, 'MÃ XE/MMTB': 'NO_NAME', 'TÊN XE/MMTB': '' }])), 'VEHICLE', 'ALL', [type], [category]);
  expect(result.map(row => row.state)).toEqual(['duplicate', 'invalid']);
  const implement = await previewFleetAssetImport(fileFromBook(workbook([{ ...source, 'MÃ CHỦNG LOẠI': 'DAN_CAY', 'MÃ NHÓM': 'THIET_BI_PHU_TRO', 'MÃ TÌNH TRẠNG KỸ THUẬT': 'BROKEN' }])), 'IMPLEMENT', 'ALL', [], [category]);
  expect(implement[0].state).toBe('invalid');
});
it('validates calendar dates and serial dates without rolling invalid dates forward', () => {
  expect(strictExcelDate('29/02/2024')).toBe('2024-02-29'); expect(strictExcelDate(45000)).toBe('2023-03-15');
  expect(() => strictExcelDate('29/02/2026')).toThrow('không tồn tại'); expect(() => strictExcelDate(60)).toThrow('không tồn tại');
});
it('validates source catalogs before a backend normalization could discard values', async () => {
  vi.mocked(apiClient.get).mockImplementation(async (_url, config:any) => ({ data: { data: config?.params?.type === 'COMPLEX' ? [{ code: 'KOUN_MOM', name: 'Khu liên hợp Koun Mom', status: 'HOAT_DONG' }] : config?.params?.type === 'VEHICLE_GROUP' ? [{code:'MAY_CONG_TRINH',status:'HOAT_DONG'}] : [{name:'NHẬT BẢN',status:'HOAT_DONG'}] } } as any));
  vi.mocked(schedulingApi.locations).mockResolvedValue([{ name: 'Bãi DP' }] as any);
  const rows = await previewFleetAssetImport(fileFromBook(workbook([{ ...source, 'XUẤT XỨ': 'Nhật Bản', 'NƠI TẬP KẾT': 'Bãi DP' }, { ...source, 'MÃ XE/MMTB': '0002', 'XUẤT XỨ': 'Không có', 'NƠI TẬP KẾT': 'Bãi ảo' }])), 'VEHICLE', 'KOUN_MOM', [type], []);
  expect(rows.map(row => row.state)).toEqual(['ready', 'invalid']);
  expect(rows[0].payload.origin).toBe('NHẬT BẢN'); expect(rows[1].message).toContain('danh mục hoạt động');
  expect(apiClient.get).toHaveBeenCalledWith('/catalogs', { params: { type: 'VEHICLE_ORIGIN' } });
});
it('reports partial saves and checks DB before retrying a lost response', async () => {
  const rows = await previewFleetAssetImport(fileFromBook(workbook([source, { ...source, 'MÃ XE/MMTB': '0002' }, { ...source, 'MÃ XE/MMTB': '0003' }])), 'VEHICLE', 'KOUN_MOM', [type], [category]);
  expect(rows[0].payload).toMatchObject({ totalMachineHours: 0, odoKm: 0, status: 'CHO_PHAN_CONG' });
  expect(rows[0].payload).not.toHaveProperty('assignedUnitCode');
  vi.mocked(apiService.createVehicle).mockResolvedValueOnce({} as any).mockRejectedValueOnce(new Error('Mất kết nối'));
  const results: AssetImportRow[] = [];
  await saveFleetAssetRows(rows, new Set([2, 3, 4]), row => results.push(row));
  expect(results.map(row => row.state)).toEqual(['created', 'failed', 'ready']);
  vi.mocked(apiService.getVehicles).mockResolvedValue([{ internalCode: '0002' }] as any);
  await saveFleetAssetRows([results[1]], new Set([3]), row => results.push(row));
  expect(results[results.length - 1]?.state).toBe('duplicate'); expect(apiService.createVehicle).toHaveBeenCalledTimes(2);
});
it('only creates selected eligible rows and never calls an upsert/import endpoint', async () => {
  const rows = await previewFleetAssetImport(fileFromBook(workbook([{ ...source, 'MÃ CHỦNG LOẠI': 'DAN_CAY', 'MÃ NHÓM': 'THIET_BI_PHU_TRO' }])), 'IMPLEMENT', 'KOUN_MOM', [], [category]);
  await saveFleetAssetRows(rows, new Set(), () => {}); expect(apiService.createImplement).not.toHaveBeenCalled();
  await saveFleetAssetRows(rows, new Set([2]), () => {}); expect(apiService.createImplement).toHaveBeenCalledWith(expect.objectContaining({ code: '0001', status: 'CHO_PHAN_CONG' }), true);
});
it('rejects files with the wrong type, invalid bytes or missing app sheets', async () => {
  await expect(readExcelFile(new File([], 'file.csv'))).rejects.toThrow('.xlsx');
  const broken = new File([], 'empty.xlsx'); Object.defineProperty(broken, 'arrayBuffer', { value: async () => new ArrayBuffer(0) });
  await expect(readExcelFile(broken)).rejects.toThrow('hỏng');
  await expect(readFleetAssetFile(fileFromBook(workbook([source], 'Khác')), 'VEHICLE')).rejects.toThrow('mẫu');
});

const vehicle: FleetReportRow = { id: 1, vehicleId: 1, code: '0001', name: 'Máy đào', plate: '70C', complexCode: 'KOUN_MOM', complexName: 'Koun Mom', unitName: 'DP', status: 'HOAT_DONG', recordCode: 'P001', source: 'WORKSHOP', date: '2026-10-14', inspectionDate: '2026-10-14', inspectionExpiryDate: '2027-10-14', fromUnit: undefined, cost: 0 };
const report: FleetReport = { period: 'month', startDate: '2026-10-01', endDate: '2026-10-31', generatedAt: '2026-10-14', timezone: 'Asia/Ho_Chi_Minh', vehicles: [vehicle], repairs: [vehicle], maintenance: [vehicle], inspections: [vehicle], transfers: [{ ...vehicle, status: 'COMPLETED', fromUnit: 'DP1', toUnit: 'LP1' }], summary: [], trend: [] };
it.each(['vehicles', 'repairs', 'maintenance', 'inspections', 'transfers'] as const)('roundtrips %s report with scope metadata and no database writes', async category => {
  const records = report[category];
  const book = fleetReportWorkbook(report, category, records, 'period', { complexCode: 'KOUN_MOM' });
  const result = await readReportComparison(fileFromBook(book), report, category, 'period', records, { complexCode: 'KOUN_MOM' });
  expect(result.warnings).toEqual([]); expect(result.rows.map(row => row.state)).toEqual(['same']);
  expect(apiService.createVehicle).not.toHaveBeenCalled(); expect(apiService.createImplement).not.toHaveBeenCalled();
  expect(comparisonWorkbook(result).SheetNames).toContain('DB đối chiếu');
});
it('separates all result groups and refuses missing or duplicated ticket keys', () => {
  const { data, headers } = reportExcelData('vehicles', [vehicle], 'current');
  const rows = compareReportRows([data[0], { ...data[0], 'Mã xe': 'CHANGED', 'Tên xe / MMTB': 'Khác' }, { ...data[0], 'Mã xe': 'FILE' }, { ...data[0], 'Mã xe': '' }], [data[0], { ...data[0], 'Mã xe': 'CHANGED' }, { ...data[0], 'Mã xe': 'DB' }], 'vehicles', 'current', headers);
  expect(new Set(rows.map(row => row.state))).toEqual(new Set(['same', 'changed', 'fileOnly', 'dbOnly', 'invalid']));
  const ticket = reportExcelData('repairs', [vehicle], 'period');
  expect(compareReportRows([ticket.data[0], ticket.data[0]], ticket.data, 'repairs', 'period', ticket.headers).every(row => row.state === 'invalid')).toBe(true);
  expect(compareReportRows([{ ...ticket.data[0], 'Nguồn hồ sơ': '' }], [], 'repairs', 'period', ticket.headers)[0].state).toBe('invalid');
});
it('warns on mismatched period, filters, scope and rejects the wrong report category', async () => {
  const file = fileFromBook(fleetReportWorkbook(report, 'vehicles', [vehicle], 'current', { complexCode: 'SNOUL', filters: 'unit=DP' }));
  const result = await readReportComparison(file, { ...report, endDate: '2026-10-30' }, 'vehicles', 'period', [], { complexCode: 'KOUN_MOM' });
  expect(result.warnings).toHaveLength(4);
  await expect(readReportComparison(file, report, 'inspections', 'current', [], { complexCode: 'KOUN_MOM' })).rejects.toThrow('Loại báo cáo');
});
it('compares the current service sheet without treating vehicles as tickets', async () => {
  const repairVehicle = { ...vehicle, status: 'SUA_CHUA', condition: 'Hỏng' };
  const book = fleetReportWorkbook({ ...report, vehicles: [repairVehicle] }, 'repairs', [], 'all', { complexCode: 'KOUN_MOM' });
  const result = await readReportComparison(fileFromBook(book), report, 'repairs', 'current', [repairVehicle], { complexCode: 'KOUN_MOM' });
  expect(result.rows[0].state).toBe('same'); expect(result.warnings[0]).toContain('Xe hiện tại');
});

it('accepts actual XLS binary workbooks and rejects an empty asset template', async () => {
  const book = workbook([source]);
  const bytes = XLSX.write(book, { type: 'array', bookType: 'biff8' });
  const file = new File([bytes], 'legacy.xls'); Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes });
  expect((await readFleetAssetFile(file, 'VEHICLE'))[0].source.code).toBe('0001');
  const empty = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(empty, XLSX.utils.aoa_to_sheet([Object.keys(source)]), 'Xe_MMTB');
  await expect(previewFleetAssetImport(fileFromBook(empty), 'VEHICLE', 'KOUN_MOM', [type], [])).rejects.toThrow('không có dòng');
});

it('keeps every source column for review and prevents sample records from entering the real DB', async () => {
  const file = fileFromBook(workbook([{ ...source, 'Ghi chú bổ sung': 'Giữ nguyên', 'MÃ XE/MMTB': 'MAU-KM-001' }]));
  const result = await previewFleetAssetImport(file, 'VEHICLE', 'KOUN_MOM', [type], []);
  expect(result[0].state).toBe('invalid'); expect(result[0].original?.['Ghi chú bổ sung']).toBe('Giữ nguyên');
  await expect(readFleetAssetFile(fileFromBook(workbook([source]), 'DU_LIEU_MAU_Xe.xlsx'), 'VEHICLE')).rejects.toThrow('minh họa');
  expect(apiService.createVehicle).not.toHaveBeenCalled();
});

it('uses one file for the five groups and infers the save route from the common type ID', async () => {
  const attached = { id: 8, code: 'DAN_CAY', name: 'Dàn cày', assetGroup: 'THIET_BI_PHU_TRO', active: true, implementCategory: 'DAN_CAY' } as any;
  const file = fileFromBook(workbook([source, { ...source, 'MÃ XE/MMTB': '0002', 'MÃ CHỦNG LOẠI': 'DAN_CAY', 'MÃ NHÓM': 'THIET_BI_PHU_TRO' }]));
  const rows = await previewUnifiedFleetAssetImport(file, 'KOUN_MOM', [type, attached], [category], 'KLH');
  expect(rows.map(row => row.state)).toEqual(['ready','ready']);
  expect(rows[0].payload).toMatchObject({ vehicleTypeId: 1 });
  expect(rows[1].payload).toMatchObject({ vehicleTypeId: 8, category: 'DAN_CAY' });
  expect(apiService.createVehicle).not.toHaveBeenCalled(); expect(apiService.createImplement).not.toHaveBeenCalled();
});
it('roundtrips the downloaded unified template for both vehicles and implements without allocation', async () => {
    const attached = { id: 8, code: 'DAN_CAY', name: 'Dàn cày', assetGroup: 'THIET_BI_PHU_TRO', active: true, implementCategory: 'DAN_CAY' } as any;
    const book = await templateBook('ALL', [type, attached], [category], 'KLH');
    const headers = XLSX.utils.sheet_to_json<string[]>(book.Sheets.Xe_MMTB, { header: 1 })[0];
    const data = [source, { ...source, 'MÃ XE/MMTB': '0002', 'MÃ CHỦNG LOẠI': 'DAN_CAY', 'MÃ NHÓM': 'THIET_BI_PHU_TRO' }];
    book.Sheets.Xe_MMTB = XLSX.utils.aoa_to_sheet([headers, ...data.map(row => headers.map(header => row[header.replace(/\s*\(\*\)/g, '') as keyof typeof row] ?? ''))]);
    const rows = await previewUnifiedFleetAssetImport(fileFromBook(book), 'KOUN_MOM', [type, attached], [category], 'KLH');
    expect(rows.map(row => [row.kind, row.state, row.allocation])).toEqual([['VEHICLE', 'ready', undefined], ['IMPLEMENT', 'ready', undefined]]);
    await saveFleetAssetRows(rows, new Set(rows.map(row => row.id)), () => {});
    expect(apiService.createVehicle).toHaveBeenCalledTimes(1);
    expect(apiService.createImplement).toHaveBeenCalledTimes(1);
    expect(fleetTransfersApi.create).not.toHaveBeenCalled();
});
it('retains the original import permission when one file contains multiple functions', async () => {
  useAppStore.setState({ currentUser: { id: 1, role: 'FARM_MANAGER' } as any });
  const rows = await previewUnifiedFleetAssetImport(fileFromBook(workbook([source])), 'KOUN_MOM', [type], [], 'KLH');
  expect(rows[0].state).toBe('invalid'); expect(rows[0].message).toContain('chưa có quyền');
});

it('shows the last numeric code of every series beside the selected name without filling the new asset code', async () => {
 const existing = ['CHT-MĐA-009', 'CHT-MĐA-100', 'CHT-MĐA-010', 'THUE-MĐA-002'].map(code => ({ code, name: 'Máy đào', complex: 'KOUN_MOM', typeName: 'Máy đào' }));
 const { book } = await buildFleetAssetTemplate('ALL', [type], [], 'KLH', [], [], {}, existing);
 const sheet = book.getWorksheet('Xe_MMTB')!;
 expect(sheet.getCell('C1').value).toBe('MÃ CUỐI ĐÃ CẤP (THAM KHẢO)');
 expect(book.getWorksheet('Ten_Hien_Co')!.getCell('C2').value).toBe('CHT-MĐA-100 | THUE-MĐA-002');
 expect(sheet.getCell('C2').value).toMatchObject({ formula: expect.stringContaining("'Ten_Hien_Co'!$A$2:$C$2") });
 expect(sheet.getCell('C51').value).toMatchObject({ formula: expect.stringContaining('$A51') });
 expect(sheet.getCell('B2').formula).toContain('IF(OR(');
 expect(book.calcProperties.fullCalcOnLoad).toBe(true);
 const loaded = XLSX.read(await book.xlsx.writeBuffer(), { type: 'buffer' });
 expect(await readFleetAssetFile(fileFromBook(loaded), 'VEHICLE')).toEqual([]);
});

it.each(['KLH', 'THUÊ'] as const)('suggests sequential codes for %s using the first unused number across the shared prefix and earlier input rows', async ownership => {
 const existing = [
  { code: 'XE-009', name: 'Xe A', complex: 'KOUN_MOM', typeName: 'Máy' },
  { code: 'XE-100', name: 'Xe B', complex: 'KOUN_MOM', typeName: 'Máy' },
 ];
 const { book } = await buildFleetAssetTemplate('ALL', [type], [], ownership, [], [], {}, existing);
 const input = book.getWorksheet('Xe_MMTB')!;
 expect(book.getWorksheet('Ten_Hien_Co')!.getCell('E2').value).toBe(53);
 expect(input.getCell('B2').formula).toContain('COUNTIFS(');
 expect(input.getCell('B2').formula).toContain('$B$1:B1');
 expect(input.getCell('B51').formula).toContain('$B$1:B50');
 expect(input.getCell('B51').formula).not.toContain('B51,');
 expect(input.columns.filter(c => c.hidden)).toHaveLength(3);
 const loaded = XLSX.read(await book.xlsx.writeBuffer(), { type: 'buffer' });
 expect(await readFleetAssetFile(fileFromBook(loaded), 'VEHICLE')).toEqual([]);
});

it.each(['KLH', 'THUÊ'] as const)('fills 005 before 007 when five existing %s assets use 001/002/003/004/006', async ownership => {
 const existing = { name: 'Máy đào', vehicleTypeCode: 'MDA', assetGroup: 'MAY_CONG_TRINH', complexCode: 'KOUN_MOM', catalogAttributes: { ownership } };
 vi.mocked(apiService.getVehicles).mockResolvedValue([1,2,3,4,6].map((n,i) => ({ ...existing, name: i === 0 ? 'Máy đào' : 'Tên khác', internalCode: `CHT-MĐA-${String(n).padStart(3, '0')}` })) as any);
 const input = Array.from({ length: 3 }, () => ({ ...source, 'MÃ XE/MMTB': '', 'THUỘC': ownership, ...(ownership === 'THUÊ' ? { 'SỐ HỢP ĐỒNG THUÊ': 'HD-QA', 'ĐƠN VỊ CHO THUÊ XE': 'Nhà thầu A', 'NGÀY BẮT ĐẦU THUÊ': '2026-11-01', 'NGÀY KẾT THÚC THUÊ': '2026-12-01' } : {}) }));
 const rows = await previewUnifiedFleetAssetImport(fileFromBook(workbook(input)), 'ALL', [type], [], ownership);
 expect(rows.map(row => row.code)).toEqual(['CHT-MĐA-005', 'CHT-MĐA-007', 'CHT-MĐA-008']);
});

it.each(['KLH', 'THUÊ'] as const)('explains cross-name series and the selected code in the %s input sheet', async ownership => {
 const existing = [
  { name: 'Cần dài M.Đào Sumitomo (16m)', code: 'CHT-CMĐ-003', complex: 'KOUN_MOM', typeName: 'Cần dài' },
  { name: 'Cần dài M.Đào Doosan (12m)', code: 'CHT-CMĐ-004', complex: 'KOUN_MOM', typeName: 'Cần dài' },
 ];
 const { book } = await buildFleetAssetTemplate('ALL', [type], [], ownership, [], [], {}, existing);
 const names = book.getWorksheet('Ten_Hien_Co')!;
 const row = [...Array(names.rowCount - 1)].map((_,i) => names.getRow(i+2)).find(r => r.getCell(1).value === existing[0].name)!;
 expect(row.getCell(7).value).toContain('mã CHT-CMĐ-004 đã dùng cho Cần dài M.Đào Doosan (12m)');
 expect(row.getCell(7).value).toContain('Cột C chỉ là mã cuối theo tên');
 const sheet = book.getWorksheet('Xe_MMTB')!;
 expect(sheet.getCell('D1').value).toBe('GIẢI THÍCH MÃ GỢI Ý');
 expect(sheet.getCell('D2').formula).toContain('$B2');
 expect(sheet.getCell('D51').formula).toContain('$B51');
 expect(sheet.getCell('D2').alignment.wrapText).toBe(true);
 const loaded = XLSX.read(await book.xlsx.writeBuffer(), { type: 'buffer' });
 expect(await readFleetAssetFile(fileFromBook(loaded), 'VEHICLE')).toEqual([]);
});

it.each(['KLH', 'THUÊ'] as const)('ignores template explanation and reference columns during %s upload and save, while duplicate codes remain blocked', async ownership => {
 const rental = ownership === 'THUÊ' ? { 'SỐ HỢP ĐỒNG THUÊ': 'HD-QA', 'ĐƠN VỊ CHO THUÊ XE': 'Nhà thầu A', 'NGÀY BẮT ĐẦU THUÊ': '2026-11-01', 'NGÀY KẾT THÚC THUÊ': '2026-12-01' } : {};
 const helper = { 'MÃ CUỐI ĐÃ CẤP (THAM KHẢO)': 'XE-006', 'GIẢI THÍCH MÃ GỢI Ý': 'Mã XE-006 thuộc xe tên khác; đây chỉ là giải thích.' };
 const data = [5,7,8].map(n => ({ ...source, ...rental, ...helper, 'THUỘC': ownership, 'MÃ XE/MMTB': `XE-${String(n).padStart(3, '0')}` }));
 const parsed = await readFleetAssetFile(fileFromBook(workbook(data)), 'VEHICLE');
 expect(parsed).toHaveLength(3);
 for (const row of parsed) { expect(row.source).not.toHaveProperty('lastCode'); expect(row.source).not.toHaveProperty('codeReason'); expect(JSON.stringify(row.source)).not.toContain(helper['GIẢI THÍCH MÃ GỢI Ý']); }
 const rows = await previewUnifiedFleetAssetImport(fileFromBook(workbook(data)), 'KOUN_MOM', [type], [], ownership);
 expect(rows.map(row => row.state)).toEqual(['ready','ready','ready']);
 await saveFleetAssetRows(rows, new Set(rows.map(row => row.id)), () => {});
 expect(apiService.createVehicle).toHaveBeenCalledTimes(3);
 for (const [payload] of vi.mocked(apiService.createVehicle).mock.calls) { expect(JSON.stringify(payload)).not.toContain(helper['GIẢI THÍCH MÃ GỢI Ý']); expect(payload).not.toHaveProperty('codeReason'); expect(payload).not.toHaveProperty('lastCode'); }
 vi.mocked(apiService.createVehicle).mockClear();
 const duplicateData = [{ ...data[0] }, { ...data[1], 'MÃ XE/MMTB': data[0]['MÃ XE/MMTB'] }, data[2]];
 const duplicates = await previewUnifiedFleetAssetImport(fileFromBook(workbook(duplicateData)), 'KOUN_MOM', [type], [], ownership);
 expect(duplicates.map(row => row.state)).toEqual(['duplicate','duplicate','ready']);
 await saveFleetAssetRows(duplicates, new Set(duplicates.map(row => row.id)), () => {});
 expect(apiService.createVehicle).toHaveBeenCalledTimes(1);
 expect(apiService.createVehicle).toHaveBeenCalledWith(expect.objectContaining({ code: 'XE-008' }), true);
});

it.each(['KLH','THUÊ',undefined] as const)('styles %s exports without changing a value, header or column', async ownership => {
 const rows = [{ assetType: 'VEHICLE', code: '0001', name: 'Máy đào', phone: '0012345', frame: '000789', group: 'MAY_CONG_TRINH', complex: 'KOUN_MOM', hours: 0, km: 12.5, ownership: ownership || 'KLH', status: 'Hư hỏng / Cần sửa chữa', rentalContractNumber: '000HD', rentalStartDate: '2026-11-01', rentalEndDate: '2026-12-01' }, { assetType: 'IMPLEMENT', code: 'NC-001', name: 'Dàn cày', group: 'THIET_BI_PHU_TRO', status: 'Đang chờ vận hành' }] as any;
 const plain = fleetAssetWorkbook(rows, code => code, ownership);
 const styled = await styledFleetAssetWorkbook(rows, code => code, ownership);
 const serialized = XLSX.read(await styled.xlsx.writeBuffer(), { type: 'buffer' });
 expect(XLSX.utils.sheet_to_json(serialized.Sheets.Xe_MMTB, { header: 1, defval: '' })).toEqual(XLSX.utils.sheet_to_json(plain.Sheets.Xe_MMTB, { header: 1, defval: '' }));
 const sheet = styled.getWorksheet('Xe_MMTB')!;
 expect(sheet.views[0]).toMatchObject({ state: 'frozen', xSplit: 3, ySplit: 1 });
 expect(sheet.getCell('A1').fill).toMatchObject({ fgColor: { argb: 'FF12523D' } });
 expect(sheet.getCell('B2').value).toBe('0001');
 expect(sheet.getCell('B2').numFmt).toBe('@');
 expect(sheet.autoFilter).toBeTruthy();
 expect(sheet.pageSetup.orientation).toBe('landscape');
});

it('normalizes dotted dates without accepting mixed separators or junk timestamps', () => {
  expect(strictExcelDate('12.2.2026')).toBe('2026-02-12');
  expect(strictExcelDate('29.2.2024')).toBe('2024-02-29');
  expect(() => strictExcelDate('31.2.2026')).toThrow('không tồn tại');
  expect(() => strictExcelDate('12.2/2026')).toThrow('dd/mm/yyyy');
  expect(() => strictExcelDate('2026-02-12Ttào lao')).toThrow('không hợp lệ');
});
