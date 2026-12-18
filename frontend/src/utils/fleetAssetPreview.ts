import { fleetIdentityKeys } from '../../../backend/src/common/utils/vehicle-identity';
import { matchCatalog, catalogSuggestions } from '../../../backend/src/common/utils/catalog-code';
import { ASSET_CODE_LABEL, firstUseYearError, receptionAgeError, assetCodeConflict, receptionConditionKind } from './fleetReception';
import { apiClient, apiService } from '../api/client';
import { schedulingApi } from '../api/scheduling';
import { CatalogItem } from '../data/catalogData';
import { VehicleTypeMaster } from '../types';
import { AssetKind, assetFieldLabel, IMPLEMENT_CATEGORY_CODES, readFleetAssetFile } from './fleetAssetExcel';
import { excelText, strictExcelDate } from './excelFile';
import { normalizeMasterDataKey } from './masterDataNormalization';
import { fleetTransfersApi } from '../api/fleetTransfersApi';
import { transferImportDate } from './fleetAllocation';
import { fleetImportUnits, importUnitManager } from './fleetImportReferences';
import { canUseScreen, usePermissions } from '../store/usePermissions';
import { useAppStore } from '../store/useAppStore';
import { resolveImplementGroup } from './fleetAssets';
import { assetOwnership } from './fleetRental';

export type ImportState = 'ready' | 'invalid' | 'duplicate' | 'other' | 'created' | 'failed' | 'unallocated';
export interface ImportAllocation { toUnitId: number; requestedDate: string; receiverPerson: string; reason: string; unitName?: string; managerName?: string; managerPhone?: string; destination?: string }
export interface AssetImportRow {
  id: number; kind: AssetKind; code: string; name: string; source: Record<string, unknown>; payload: Record<string, unknown>;
  original?: Record<string, unknown>;
  codeHint?: string;
  allocation?: ImportAllocation;
  state: ImportState; message: string; issues?: string[]; fieldErrors?: Record<string, string[]>; warnings?: string[]; fieldWarnings?: Record<string, string[]>;
}
export const IMPORT_STATES: Record<ImportState, string> = { ready: 'Hợp lệ', invalid: 'Lỗi dữ liệu', duplicate: 'Trùng / Bỏ qua', other: 'Loại hồ sơ khác / Bỏ qua', created: 'Đã tạo', failed: 'Lỗi khi lưu', unallocated: 'Đã tạo / Cần kiểm tra phân bổ' };
const codeKey = (value: unknown) => excelText(value).toLocaleUpperCase('vi-VN');
const missing = (value: unknown) => value === '' || value == null;
const identityFields = ['code','bravo','plate','frame','engine'] as const;
const identityLabels = {code:'Mã MMTB',bravo:'Mã Bravo',plate:'biển số',frame:'số khung',engine:'số máy'};

async function existingAssetIdentifiers(categories: CatalogItem[] = []) {
  const [vehicles, equipment] = await Promise.all([apiService.getVehicles(), apiService.getAllImplements()]);
  const categoryByCode = new Map(categories.map(category => [category.code, category]));
  return [
    ...vehicles.map(vehicle => ({ code: vehicle.internalCode, name: vehicle.name || vehicle.brandModel, assetType: 'VEHICLE',
      ownership: assetOwnership(vehicle.catalogAttributes?.ownership), complex: vehicle.complexCode || '', group: vehicle.assetGroup?.trim() || '', typeCode: vehicle.vehicleTypeCode || vehicle.categoryCode || '',
      keys: fleetIdentityKeys({ code: vehicle.internalCode, plate: vehicle.plateNumber === 'Chưa gắn biển' ? '' : vehicle.plateNumber, bravoCode: vehicle.bravoCode, assetCode: vehicle.assetCode, frameNumber: vehicle.frameNumber, engineNumber: vehicle.engineNumber }),
    })),
    ...equipment.items.map(asset => ({ code: asset.code, name: asset.name, assetType: 'IMPLEMENT',
      ownership: assetOwnership(asset.catalogAttributes?.ownership), complex: asset.unit, group: resolveImplementGroup(asset.sourceGroup, categoryByCode.get(asset.category), asset.assetGroup), typeCode: asset.vehicleType?.code || asset.category,
      keys: fleetIdentityKeys(asset),
    })),
  ];
}

export async function previewFleetAssetImport(file: File, kind: AssetKind, complex: string, types: VehicleTypeMaster[], categories: CatalogItem[], menuOwnership?: 'KLH' | 'THUÊ', automatic = false, receipt = false): Promise<AssetImportRow[]> {
  const [rawInput, existing, groupResponse, complexResponse] = await Promise.all([
    readFleetAssetFile(file, kind), existingAssetIdentifiers(categories),
    apiClient.get('/catalogs', { params: { type: 'VEHICLE_GROUP' } }),
    apiClient.get('/catalogs', { params: { type: 'COMPLEX', headerScope: 'reference' } }),
  ]);
  const groups: CatalogItem[] = groupResponse.data?.data || groupResponse.data;
  const complexRows: CatalogItem[] = complexResponse.data?.data || complexResponse.data;
  const complexes = complexRows.filter(item => item.status === 'HOAT_DONG')
    .map(item => ({ ...item, aliases: [item.name.replace(/^Khu liên hợp\s+/iu, '')] }));
  const activeGroups = groups.filter(item => item.status === 'HOAT_DONG').map(item => item.code);
  const activeTypes = types.filter(type => type.active);
  const typeReferences = [
    ...activeTypes,
    ...categories.filter(item => item.status === 'HOAT_DONG' && IMPLEMENT_CATEGORY_CODES.includes(item.code)
      && !activeTypes.some(type => type.code === item.code))
      .map(item => ({ code: item.code, name: item.name, assetGroup: item.metadataJson?.assetGroup })),
  ];
  for(const row of rawInput) {
    for(const [field,items,type]of [['category',types,'VEHICLE_TYPE'],['assetGroup',groups,'VEHICLE_GROUP']] as const){
      const match=matchCatalog<{ name: string; code: string }>(row.source[field],items,type);
      if(match)row.source[field]=match.code;
    }
    const { source } = row;
    if (missing(source.assetGroup) && !missing(source.groupLabel)) {
      const group = matchCatalog(source.groupLabel, groups, 'VEHICLE_GROUP');
      source.assetGroup = group?.code || source.groupLabel;
    }
    if (missing(source.category) && !missing(source.typeLabel)) {
      const candidates = typeReferences.filter(type => !source.assetGroup || type.assetGroup === source.assetGroup);
      const type = matchCatalog(source.typeLabel, candidates, 'VEHICLE_TYPE');
      source.category = type?.code || source.typeLabel;
    }
    const complex = matchCatalog(row.source.complexCode, complexes, 'COMPLEX');
    if(complex)row.source.complexCode=complex.code;
  }
  const codeHints = new Map<number, string>();
  if (menuOwnership) {
    const byName = new Map<string, typeof existing>();
    const series = /^(.+-)(\d+)$/;
    const usedByPrefix = new Map<string, Set<number>>();
    for (const asset of existing) {
      if (asset.ownership !== menuOwnership || (complex !== 'ALL' && asset.complex !== complex)) continue;
      const key = normalizeMasterDataKey(asset.name);
      if (!key) continue;
      const names = byName.get(key) || [];
      names.push(asset);
      byName.set(key, names);
    }
    for (const code of [...existing.flatMap(asset => asset.keys.code), ...rawInput.map(row => fleetIdentityKeys(row.source).code[0])]) {
      const match = code?.match(series);
      if (match && Number.isSafeInteger(Number(match[2]))) {
        const used = usedByPrefix.get(match[1]) || new Set<number>();
        used.add(Number(match[2])); usedByPrefix.set(match[1], used);
      }
    }
    for (const { line, source } of rawInput) {
      const matches = (byName.get(normalizeMasterDataKey(excelText(source.name))) || []).filter(asset =>
        (!source.complexCode || source.complexCode === asset.complex) && (!source.category || source.category === asset.typeCode) &&
        (!source.assetGroup || source.assetGroup === asset.group) && (!source.assetType || source.assetType === asset.assetType));
      const first = matches[0];
      if (!first) continue;
      codeHints.set(line, `Đang có ${matches.length} hồ sơ cùng tên. Mã hiện có: ${matches.slice(0, 4).map(asset => asset.code).join(', ')}${matches.length > 4 ? ', …' : '.'}`);
      if (!matches.every(asset => asset.complex === first.complex && asset.group === first.group && asset.typeCode === first.typeCode && asset.assetType === first.assetType)) continue;
      if (missing(source.complexCode)) source.complexCode = first.complex;
      if (missing(source.assetGroup)) source.assetGroup = first.group;
      if (missing(source.category)) source.category = first.typeCode;
      if (!missing(source.code)) continue;
      const pattern = first.keys.code[0]?.match(series);
      if (!pattern || !matches.every(asset => asset.keys.code[0]?.match(series)?.[1] === pattern[1])) continue;
      const used = usedByPrefix.get(pattern[1]) || new Set<number>();
      let next = 1;
      while (used.has(next)) next++;
      used.add(next); usedByPrefix.set(pattern[1], used);
      source.code = `${pattern[1]}${String(next).padStart(pattern[2].length, '0')}`;
      codeHints.set(line, `${codeHints.get(line)} Mã mới đề xuất: ${source.code}.`);
    }
  }
  const identityCounts=Object.fromEntries(identityFields.map(field=>[field,new Map<string,number>()])) as Record<typeof identityFields[number],Map<string,number>>;
  rawInput.forEach(row=>{const keys=fleetIdentityKeys(row.source);for(const field of identityFields)for(const key of keys[field])identityCounts[field].set(key,(identityCounts[field].get(key)||0)+1);});
  const existingKeys=Object.fromEntries(identityFields.map(field=>[field,new Set(existing.flatMap(row=>row.keys[field]))])) as Record<typeof identityFields[number],Set<string>>;
  const input: typeof rawInput = rawInput.map(row => { const type = types.find(type => type.code === row.source.category); const resolved = type?.implementCategory || IMPLEMENT_CATEGORY_CODES.includes(String(row.source.category)) ? 'IMPLEMENT' : type || automatic ? 'VEHICLE' : undefined; return resolved && (automatic || !row.source.assetType) ? { ...row, source: { ...row.source, assetType: resolved } } : row; });
  if (!input.length) throw new Error('File không có dòng dữ liệu để nhập.');
  const relevant = input.filter(r => !r.source.assetType || r.source.assetType === kind);
  const units = (relevant as any[]).some(row => !missing(row.source.assignedUnitCode) || !missing(row.source.managerName)) ? await fleetImportUnits(complex) : [];
  const catalogFields = { origin:'VEHICLE_ORIGIN', purchaseCondition:'PURCHASE_CONDITION', supplier:'SUPPLIER', companyOwner:'COMPANY_OWNER', rentalContractor:'RENTAL_CONTRACTOR', fuelType: 'FUEL_TYPE', meterStatus: 'METER_STATUS' };
  const references = new Map<string, Array<{name:string;code?:string;type?:string}>>();
  await Promise.all(Object.entries(catalogFields).filter(([field]) => relevant.some(row => !missing(row.source[field]))).map(async ([field, type]) => {
    const response = await apiClient.get('/catalogs', { params: { type } });
    const items = response.data?.data || response.data;
    references.set(field, items.filter((item: CatalogItem) => item.status === 'HOAT_DONG'));
  }));
  const locationField = kind === 'VEHICLE' ? 'currentLocationName' : 'gatheringLocation';
  if (relevant.some(row => !missing(row.source[locationField]))) references.set(locationField, (await schedulingApi.locations({ active: true, complexCode: complex === 'ALL' ? undefined : complex })).map(item => ({name:item.name})));
  const masterData = relevant.some(row=>!missing(row.source.manufacturer)||!missing(row.source.modelName)||!missing(row.source.brand)||!missing(row.source.model)) ? await Promise.all([apiClient.get('/vehicles/manufacturers/list'),apiClient.get('/vehicles/models/list')]).then(res=>res.map(r=>r.data?.data||r.data)) : [[],[]];
  return input.map(({ line, source, original, parseErrors, parseFieldErrors }): AssetImportRow => {
    const row: AssetImportRow = { id: line, kind, code: excelText(source.code), name: excelText(source.name), source, original, payload: {}, state: 'ready', message: '', codeHint: codeHints.get(line), fieldErrors: receipt ? {} : { ...parseFieldErrors } };
    if (/^MAU-KM-/i.test(row.code)) return { ...row, state: 'invalid', message: 'Hồ sơ mẫu minh họa không được nhập vào DB thật.', fieldErrors: { code: ['Hồ sơ mẫu minh họa không được nhập vào DB thật.'] } };
    if (source.assetType && !['VEHICLE', 'IMPLEMENT'].includes(String(source.assetType))) return { ...row, state: 'invalid', message: 'Loại hồ sơ không hợp lệ; cần VEHICLE hoặc IMPLEMENT.', fieldErrors: { assetType: ['Loại hồ sơ không hợp lệ; cần VEHICLE hoặc IMPLEMENT.'] } };
    if (source.assetType && source.assetType !== kind) return { ...row, kind: source.assetType as AssetKind, state: 'other', message: 'Không nhập loại hồ sơ này ở thao tác đang chọn.' };
    const errors: string[] = receipt ? [] : [...(parseErrors || [])];
    row.warnings = []; row.fieldWarnings = {};
    const protectedFields = ['code', 'name', 'category', 'assetGroup', 'complexCode', 'assignedUnitCode', 'ownership'];
    const invalid = (fields: string[], message: string) => {
      if (receipt && !fields.some(field => protectedFields.includes(field))) { const hint = message.replace('Sửa file và kiểm tra lại; không tự thêm.', 'Giữ nguyên để thêm danh mục khi lưu.').replace('Sửa file và kiểm tra lại.', 'Có thể giữ nguyên tên mới khi lưu.'); row.warnings!.push(hint); for (const field of fields) (row.fieldWarnings![field] ||= []).push(hint); }
      else { errors.push(message); for (const field of fields) (row.fieldErrors![field] ||= []).push(message); }
    };
    if (receipt) for (const [field, messages] of Object.entries(parseFieldErrors || {})) for (const message of messages) invalid([field], message);
    const keys=fleetIdentityKeys(source);
    const duplicates=identityFields.filter(field=>(!receipt || field === 'code') && keys[field].some(key=>(identityCounts[field].get(key)||0)>1||existingKeys[field].has(key)));
    if (duplicates.length) { const message = 'Trùng ' + duplicates.map(field => identityLabels[field]).join(', ') + ' trong file hoặc dữ liệu đã có. Không ghi đè.'; return { ...row, state: 'duplicate', message, fieldErrors: Object.fromEntries(duplicates.map(field => [({ code: 'code', bravo: 'bravoCode', plate: 'plate', frame: 'frameNumber', engine: 'engineNumber' })[field], [message]])) }; }
    const brandField=kind==='VEHICLE'?'manufacturer':'brand',modelField=kind==='VEHICLE'?'modelName':'model';
    const manufacturer=matchCatalog(source[brandField],masterData[0],'MANUFACTURER');
    if(!missing(source[brandField])&&!manufacturer)invalid([brandField], 'Hãng sản xuất chưa khớp danh mục hoạt động. Gợi ý: '+(catalogSuggestions(source[brandField],masterData[0]).join(', ')||'chọn hãng có sẵn')+'. Sửa file và kiểm tra lại; không tự thêm.');
    if(manufacturer)source[brandField]=manufacturer.name;
    if(!missing(source[modelField])){
      const candidates=masterData[1].filter(item=>item.manufacturerId===manufacturer?.id);
      const model=matchCatalog(source[modelField],candidates,'MODEL');
      if(model)source[modelField]=model.name;
      else invalid([modelField], 'Model chưa khớp hãng sản xuất. Gợi ý: '+(catalogSuggestions(source[modelField],candidates).join(', ')||'chọn model thuộc hãng')+'. Sửa file và kiểm tra lại.');
    }
    if (automatic && kind === 'VEHICLE' && !['SUPER_ADMIN','DISPATCHER'].includes(useAppStore.getState().currentUser?.role || '') && !usePermissions.getState().access?.groupId) errors.push('Bạn chưa có quyền nhập hồ sơ cho công năng này.');
    for (const [field, label] of [['code', 'Mã Xe/MMTB'], ['name', 'Tên Xe/MMTB'], ['category', 'Mã chủng loại'], ['complexCode', 'Khu liên hợp']]) if (missing(source[field])) invalid([field], `Thiếu ${label}`);
    const unit = excelText(source.complexCode);
    if (!complexes.some(row => row.code === unit)) invalid(['complexCode'], 'Mã khu liên hợp không có trong danh mục đang hoạt động');
    if (complex !== 'ALL' && unit !== complex) invalid(['complexCode'], 'Khu liên hợp khác phạm vi đang chọn');
    if (['assignedUnitCode', 'managerName', 'managerPhone', 'allocationDate'].some(field => !missing(source[field]))) {
      const matches = units.filter(item => item.complexCode === unit && [item.code, item.name].some(value => normalizeMasterDataKey(value) === normalizeMasterDataKey(excelText(source.assignedUnitCode))));
      const target = matches.length === 1 ? matches[0] : matchCatalog(source.assignedUnitCode,units.filter(item=>item.complexCode===unit),'UNIT');
      if (!target) invalid(['assignedUnitCode'], 'Đơn vị sử dụng chưa có trong phạm vi được cấp hoặc không duy nhất');
      else {
        const manager = importUnitManager(target);
        if(receipt || missing(source.managerName)&&missing(source.managerPhone)){
          row.payload.initialUnitId=target.id;
          try{const date=strictExcelDate(source.allocationDate);if(date)row.payload.initialUnitDate=date;}catch(error){invalid(['allocationDate'], 'Ngày tiếp nhận: '+(error as Error).message);}
          row.message='Đơn vị sử dụng: '+target.name+'; nhân sự lấy từ cơ cấu hiện tại. Không tạo điều chuyển.';
        } else {
        if (!manager.name || ![manager.code, manager.name].filter(Boolean).some(value => normalizeMasterDataKey(value) === normalizeMasterDataKey(excelText(source.managerName)))) invalid(['managerName'], 'Nhân sự quản lý phải là mã hoặc tên nhân sự hiện tại của đơn vị');
        if (source.managerPhone && excelText(source.managerPhone).replace(/\D/g, '') !== manager.phone.replace(/\D/g, '')) invalid(['managerPhone'], 'SĐT nhân sự không khớp danh mục hiện tại');
        try {
          const date = strictExcelDate(source.allocationDate);
          if (!date) invalid(['allocationDate'], 'Thiếu ngày phân bổ trong file');
          else row.allocation = { toUnitId: target.id, unitName: target.name, requestedDate: date, receiverPerson: manager.name, managerName: manager.name, managerPhone: manager.phone, reason: `Nhập hồ sơ từ file ${file.name}`, destination: excelText(source[kind === 'VEHICLE' ? 'currentLocationName' : 'gatheringLocation']) || undefined };
        } catch (error) { invalid(['allocationDate'], `Ngày phân bổ: ${(error as Error).message}`); }
        }
      }
      const actor = useAppStore.getState().currentUser;
      if ((actor?.role !== 'SUPER_ADMIN' && !(usePermissions.getState().access?.groupId && canUseScreen('allocation','create'))) || actor?.application === 'UNIT_DISPATCH') errors.push('Cần quyền tạo phân bổ để nhập hồ sơ có đơn vị');
    }
    const numeric: Record<string, number> = {};
    const canonical: Record<string, string> = {};
    references.forEach((names, field) => {
      if (missing(source[field])) return;
      const conditionKind = field === 'purchaseCondition' ? receptionConditionKind(excelText(source[field])) : undefined;
      const item = matchCatalog(source[field],names) || (conditionKind ? names.find(item => receptionConditionKind(item.name) === conditionKind) : undefined);
      if (item) {canonical[field] = item.name;source[field]=item.name;}
      else invalid([field], assetFieldLabel(field,kind)+' chưa khớp danh mục hoạt động. Gợi ý: '+(catalogSuggestions(source[field],names).join(', ')||'chọn tên có sẵn')+'. Sửa file và kiểm tra lại; không tự thêm.');
    });
    for (const field of ['manufactureYear', 'year', 'fuelQuotaRate', 'fuelTankCapacity', 'totalMachineHours', 'odoKm']) {
      if (missing(source[field])) continue;
      const number = Number(source[field]);
      if (!Number.isFinite(number) || number < 0) invalid([field], `${assetFieldLabel(field, kind)}: cần số không âm`);
      else if (['manufactureYear', 'year'].includes(field) && (!Number.isInteger(number) || number < 1900 || number > 2100)) invalid([field], 'Năm sản xuất cần trong khoảng 1900–2100');
      else numeric[field] = number;
    }
    const dates: Record<string, string> = {};
    for (const field of ['inspectionExpiryDate', 'roadFeeExpiryDate', 'rentalStartDate', 'rentalEndDate']) {
      try { const date = strictExcelDate(source[field]); if (date) dates[field] = date; }
      catch (error) { invalid([field], `${assetFieldLabel(field, kind)}: ${(error as Error).message}`); }
    }
    const { fuelType, meterStatus, ...assetReferences } = canonical;
    const pick = (fields: string[]) => Object.fromEntries(fields.filter(field => !missing(source[field])).map(field => [field, excelText(source[field])]));
    if (kind === 'VEHICLE') {
      const candidates = types.filter(t => t.active && (t.code === source.category || t.category === source.category) && t.assetGroup === source.assetGroup);
      const type = candidates.find(t => t.code === source.category) || (candidates.length === 1 ? candidates[0] : undefined);
      if (!type?.category) invalid(types.some(item => item.active && (item.code === source.category || item.category === source.category)) ? ['assetGroup'] : ['category'], 'Mã chủng loại/nhóm chưa có hoặc không duy nhất trong danh mục hoạt động');
      if (!activeGroups.includes(excelText(source.assetGroup))) invalid(['assetGroup'], 'Mã nhóm tài sản không hợp lệ');
      if (!missing(source.status) && !['HOAT_DONG', 'CHO_PHAN_CONG', 'BAO_DUONG', 'SUA_CHUA', 'TAM_DUNG'].includes(excelText(source.status))) invalid(['status'], 'Mã trạng thái xe không hợp lệ');
      if (!missing(source.fuelQuotaUnit) && !['L_PER_HOUR', 'L_PER_KM', 'L_PER_HA'].includes(excelText(source.fuelQuotaUnit))) invalid(['fuelQuotaUnit'], 'Đơn vị định mức nhiên liệu không hợp lệ');
      row.payload = { ...row.payload, ...pick(['code', 'name', 'plate', 'oldCode', 'bravoCode', 'assetCode', 'assetGroup', 'vehicleSubtype', 'manufacturer', 'modelName', 'origin', 'powerHp', 'frameNumber', 'engineNumber', 'fuelQuotaUnit', 'purchaseCondition', 'supplier', 'companyOwner', 'currentLocationName', 'notes']), ...assetReferences, ...numeric, ...dates, unit, complexCode: unit, category: type?.category, vehicleTypeId: type?.id, status: 'CHO_PHAN_CONG' };
      delete row.payload.year;
      const origin = [!row.allocation && !row.payload.initialUnitId && source.assignedUnitCode && `đơn vị ${source.assignedUnitCode}`, source.status && `trạng thái ${source.status}`].filter(Boolean).join('; ');
      if (origin) row.payload.notes = [row.payload.notes, `Thông tin nguồn nhập, chưa xác nhận tiếp nhận: ${origin}.`].filter(Boolean).join('\n');
    } else {
      const type = types.find(type => type.code === source.category && type.active && type.implementCategory);
      const categoryCode = type?.implementCategory || source.category;
      const category = categories.find(c => c.code === categoryCode && c.status === 'HOAT_DONG');
      if (!category || !IMPLEMENT_CATEGORY_CODES.includes(excelText(categoryCode))) invalid(['category'], 'Mã nhóm nông cụ chưa có trong danh mục hoạt động hoặc không thuộc loại nông cụ hệ thống hỗ trợ');
      if (!activeGroups.includes(excelText(source.assetGroup || category?.metadataJson?.assetGroup))) invalid(['assetGroup'], 'Mã nhóm tài sản không hợp lệ');
      if (!missing(source.technicalCondition) && !['GOOD', 'WORN_OUT', 'NEED_REPAIR'].includes(excelText(source.technicalCondition))) invalid(['technicalCondition'], 'Mã tình trạng kỹ thuật không hợp lệ');
      if (!missing(source.status) && !['CHO_PHAN_CONG', 'BAO_DUONG', 'SUA_CHUA', 'IN_DEPOT', 'ATTACHED', 'MAINTENANCE'].includes(excelText(source.status))) invalid(['status'], 'Mã trạng thái nông cụ không hợp lệ');
      if (!missing(source.usageMode) && !['ATTACHABLE', 'STANDALONE', 'UNCLASSIFIED'].includes(excelText(source.usageMode))) invalid(['usageMode'], 'Chế độ thiết bị không hợp lệ');
      if (type && source.assetGroup && source.assetGroup !== type.assetGroup) invalid(['category', 'assetGroup'], 'Loại Xe/MMTB không thuộc nhóm trong file');
      row.payload = { ...row.payload, ...pick(['code', 'name', 'category', 'standardPurpose', 'gatheringLocation', 'managerName', 'managerPhone', 'usageMode']), ...Object.fromEntries(Object.entries(assetReferences).filter(([key])=>['gatheringLocation','rentalContractor'].includes(key))), category: categoryCode, ...(type ? { vehicleTypeId: type.id } : {}), unit, status: source.technicalCondition === 'NEED_REPAIR' || source.status === 'SUA_CHUA' ? 'SUA_CHUA' : source.technicalCondition === 'WORN_OUT' || source.status === 'MAINTENANCE' || source.status === 'BAO_DUONG' ? 'BAO_DUONG' : 'CHO_PHAN_CONG', assetGroup: source.assetGroup || type?.assetGroup || category?.metadataJson?.assetGroup || undefined };
      const extra = [['Hãng', source.brand], ['Model', source.model], ['Năm SX', source.year], ['Xuất xứ', source.origin], ['Tình trạng mua', source.purchaseCondition], ['Pháp nhân sở hữu', source.companyOwner], ['Biển số',source.plate],['Số khung',source.frameNumber],['Số máy',source.engineNumber],['Ghi chú nguồn', source.maintenanceNotes]].filter(([, value]) => !missing(value)).map(([label, value]) => `${label}: ${value}`).filter(text => !String(row.payload.standardPurpose || '').includes(text));
      row.payload.standardPurpose = [row.payload.standardPurpose, ...extra, !row.allocation && !row.payload.initialUnitId && source.assignedUnitCode && `Đơn vị nguồn (chưa tiếp nhận): ${source.assignedUnitCode}`, source.status && `Trạng thái nguồn: ${source.status}`].filter(Boolean).join(' · ');
      row.message = 'Tạo hồ sơ chưa gắn xe; bộ đo, gắn xe và lịch sử từ file không được nhập qua thao tác tạo hồ sơ.';
    }
    const ownership = codeKey(source.ownership) || menuOwnership || 'KLH';
    if (!['KLH', 'THUÊ'].includes(ownership)) invalid(['ownership'], 'Thuộc phải là KLH hoặc THUÊ');
    if (menuOwnership && ownership !== menuOwnership) invalid(['ownership'], `Thuộc khác menu đang nhập (${menuOwnership}); vui lòng nhập tại đúng menu`);
    const yearError = firstUseYearError(missing(source.firstUseYear) ? undefined : String(source.firstUseYear), String(source.manufactureYear || source.year || ''));
    if (yearError) invalid(['firstUseYear'], yearError);
    const received = missing(source.receivedYear) ? '' : String(source.receivedYear).trim();
    const used = missing(source.usedYearsAtReception) ? '' : String(source.usedYearsAtReception).trim();
    const ageError = receptionAgeError({ receivedYear: received, usedYearsAtReception: used }, excelText(source.purchaseCondition), String(source.manufactureYear || source.year || ''));
    if (ageError) {
      const field = firstUseYearError(received, String(source.manufactureYear || source.year || '')) ? 'receivedYear'
        : used && !/^\d{1,4}$/.test(used) ? 'usedYearsAtReception'
        : !receptionConditionKind(excelText(source.purchaseCondition)) ? 'purchaseCondition'
        : !received ? 'receivedYear' : 'usedYearsAtReception';
      invalid([field], ageError);
    }
    if (assetCodeConflict(source)) invalid(['bravoCode', 'assetCode'], 'Mã Bravo và mã tài sản kế toán khác nhau; cần đối chiếu trước khi nhập.');
    if (!missing(source.bravoCode) || !missing(source.assetCode)) {
      const identifier = excelText(source.bravoCode || source.assetCode);
      if (kind === 'VEHICLE') Object.assign(row.payload, receipt ? { bravoCode: excelText(source.bravoCode) || undefined, assetCode: excelText(source.assetCode) || undefined } : { bravoCode: identifier, assetCode: identifier });
      else row.payload.standardPurpose = [row.payload.standardPurpose, `${ASSET_CODE_LABEL}: ${identifier}`].filter(Boolean).join(' · ');
    }
    const dualRates:Record<string,string>={};
    for(const key of ['fuelQuotaHour','fuelQuotaKm']){
      if(missing(source[key]))continue;
      const value=Number(String(source[key]).replace(',','.'));
      if(!Number.isFinite(value)||value<0)invalid([key], 'Định mức theo giờ/km phải là số không âm.');
      else dualRates[key]=String(value);
    }
    if (dualRates.fuelQuotaHour !== undefined && dualRates.fuelQuotaKm !== undefined) invalid(['fuelQuotaHour','fuelQuotaKm'], 'Mỗi xe chỉ được có một định mức: lít/giờ hoặc lít/km. Xóa một trong hai giá trị.');
    const work = excelText(source.work);
    if (work.length > 191) invalid(['work'], 'Công việc của xe tối đa 191 ký tự');
    row.payload.catalogAttributes = { ownership,...dualRates, ...(work ? { work } : {}), ...(fuelType ? { fuelType } : {}), ...(meterStatus ? { meterStatus } : {}), ...(!missing(source.firstUseYear) ? { firstUseYear: String(source.firstUseYear).trim() } : {}), ...(received ? { receivedYear: received } : {}), ...(used ? { usedYearsAtReception: used } : {}) };
    if (ownership === 'THUÊ') {
      if (!excelText(source.rentalContractNumber) || !excelText(source.rentalContractor) || !dates.rentalStartDate || !dates.rentalEndDate) invalid(['rentalContractNumber', 'rentalContractor', 'rentalStartDate', 'rentalEndDate'].filter(field => missing(source[field]) || field.endsWith('Date') && !dates[field]), 'Hồ sơ thuê mới cần số hợp đồng, nhà thầu và đủ hai ngày thuê');
      if (dates.rentalStartDate > dates.rentalEndDate) invalid(['rentalStartDate', 'rentalEndDate'], 'Ngày kết thúc thuê phải từ ngày bắt đầu');
      if (source.rentalState && !['ACTIVE', 'PAUSED'].includes(String(source.rentalState))) invalid(['rentalState'], 'Trạng thái thuê không hợp lệ');
      Object.assign(row.payload, { rentalContractNumber: excelText(source.rentalContractNumber), rentalContractor: excelText(source.rentalContractor), rentalStartDate: dates.rentalStartDate, rentalEndDate: dates.rentalEndDate, rentalState: source.rentalState || 'ACTIVE' });
    }
    if (receipt) {
      const original = { ...source };
      row.payload.receiptSource = { ...original, originalValues: row.original };
      for (const field of ['fuelQuotaUnit', 'rentalState']) if (row.fieldWarnings?.[field]?.length) delete row.payload[field];
      // Optional typed fields that cannot be represented stay verbatim in receiptSource.
      if (numeric.manufactureYear == null || !Number.isInteger(numeric.manufactureYear) || numeric.manufactureYear < 1900 || numeric.manufactureYear > 2100) delete row.payload.manufactureYear;
      const attributes = row.payload.catalogAttributes as Record<string, unknown>;
      for (const field of ['firstUseYear', 'receivedYear', 'usedYearsAtReception']) if (String(attributes[field] || '').length > 4) delete attributes[field];
      if (kind === 'VEHICLE') Object.assign(row.payload, { manufacturer: excelText(source.manufacturer) || undefined, modelName: excelText(source.modelName) || undefined });
    }
    if (errors.length) return { ...row, state: 'invalid', message: errors.join('; '), issues: errors };
    if (row.allocation) {
      if (kind === 'IMPLEMENT') {
        row.payload.managerName = row.allocation.managerName;
        row.payload.managerPhone = row.allocation.managerPhone;
      }
      row.message = `Đơn vị: ${row.allocation.unitName}; nhân sự: ${row.allocation.managerName}; ngày phân bổ: ${row.allocation.requestedDate}.`;
    }
    row.message ||= 'Tạo hồ sơ chưa phân bổ; không nhập GPS hoặc lịch sử giao nhận.';
    return row;
  });
}

export async function saveFleetAssetRows(rows: AssetImportRow[], selected: Set<number>, progress: (row: AssetImportRow) => void, canContinue = () => true) {
  for(const row of rows.filter(r=>selected.has(r.id))) if(!canUseScreen((row.payload.catalogAttributes as Record<string,unknown>|undefined)?.ownership==='THUÊ'?'rental':'fleet','import'))throw new Error('Không có quyền Nhập Excel.');
  const eligible = rows.filter(row => selected.has(row.id) && ['ready', 'failed'].includes(row.state));
  if (!eligible.length) return;
  if (eligible.some(row => row.allocation)) {
    const actor = useAppStore.getState().currentUser;
    if ((actor?.role !== 'SUPER_ADMIN' && !(usePermissions.getState().access?.groupId && canUseScreen('allocation','create'))) || actor?.application === 'UNIT_DISPATCH') throw new Error('Không có quyền phân bổ đơn vị.');
    const units = await fleetImportUnits('ALL');
    for (const row of eligible.filter(row => row.allocation)) {
      const allocation = row.allocation!;
      transferImportDate(allocation.requestedDate);
      const target = units.find(unit => unit.id === allocation.toUnitId && unit.complexCode === (row.payload.complexCode || row.payload.unit));
      if (!target || importUnitManager(target).name !== allocation.managerName || importUnitManager(target).phone !== (allocation.managerPhone || '')) throw new Error('Đơn vị hoặc nhân sự đã thay đổi. Đọc lại file trước khi nhập.');
    }
  }
  // Recheck after a lost response so retries cannot create a second record.
  const existing = await existingAssetIdentifiers();
  const savedKeys=Object.fromEntries(identityFields.map(field=>[field,new Set(existing.flatMap(row=>row.keys[field]))])) as Record<typeof identityFields[number],Set<string>>;
  for (const row of eligible) {
    const allocation = row.allocation;
    const keys=fleetIdentityKeys(row.source);
    const duplicates=identityFields.filter(field=>(!row.payload.receiptSource || field === 'code') && keys[field].some(key=>savedKeys[field].has(key)));
    if(duplicates.length){const message='Trùng '+duplicates.map(field=>identityLabels[field]).join(', ')+' khi kiểm tra lại. Không ghi đè.';progress({...row,state:'duplicate',message,issues:[message],fieldErrors:Object.fromEntries(duplicates.map(field=>[({code:'code',bravo:'bravoCode',plate:'plate',frame:'frameNumber',engine:'engineNumber'})[field],[message]]))});continue;}
    if (!canContinue()) break;
    try {
      const created = row.kind === 'VEHICLE' ? await apiService.createVehicle(row.payload,true) : await apiService.createImplement(row.payload,true);
      for(const field of identityFields)for(const key of keys[field])savedKeys[field].add(key);
      if (allocation) {
        try {
          const assetId = Number(String(created.id).replace(/\D/g, ''));
          if (!Number.isSafeInteger(assetId) || assetId < 1) throw new Error('Không xác định được ID hồ sơ vừa tạo.');
          const { unitName, ...transfer } = allocation;
          await fleetTransfersApi.create({ ...transfer, assetType: row.kind, assetId });
        } catch (error: any) {
          const message = error?.response?.data?.message || error?.message || 'Không xác nhận được kết quả phân bổ';
          progress({ ...row, state: 'unallocated', message: `Đã tạo hồ sơ. Phân bổ chưa được xác nhận: ${Array.isArray(message) ? message.join('; ') : String(message)}. Kiểm tra tại Phân bổ xe; không nhập lại hồ sơ này.` });
          // The profile is already committed; never retry its creation after an allocation failure.
          if (!error?.response || [401, 403].includes(error.response.status)) {
            for (const pending of eligible.slice(eligible.indexOf(row) + 1)) progress({ ...pending, message: 'Chưa lưu: đợt nhập đã dừng do kết nối hoặc quyền phân bổ. Có thể chọn để thử lại.' });
            break;
          }
          continue;
        }
      }
      progress({ ...row, state: 'created', fieldErrors: {}, issues: [], message: allocation ? 'Đã tạo hồ sơ và đề xuất phân bổ; chờ xác nhận giao nhận.' : row.payload.initialUnitId ? 'Đã tạo hồ sơ và đề xuất phân bổ từ Excel; chờ quyết định, biên bản và xác nhận nhận xe.' : 'Đã tạo hồ sơ mới, chưa phân bổ.' });
    } catch (error: any) {
      const status = error?.response?.status;
      const message = error?.response?.data?.message || error?.message || 'Không lưu được dòng này';
      progress({ ...row, fieldErrors: undefined, issues: undefined, state: status === 409 ? 'duplicate' : 'failed', message: `${Array.isArray(message) ? message.join('; ') : String(message)}${!error?.response ? '. Chưa xác định kết quả lưu; thử lại sẽ kiểm tra mã trong DB trước.' : ''}` });
      if (!error?.response || status === 401 || status === 403) {
        for (const pending of eligible.slice(eligible.indexOf(row) + 1)) progress({ ...pending, message: 'Chưa lưu: đợt nhập đã dừng do kết nối hoặc quyền truy cập. Có thể chọn để thử lại.' });
        break;
      }
    }
  }
}

export async function previewUnifiedFleetAssetImport(file: File, complex: string, types: VehicleTypeMaster[], categories: CatalogItem[], ownership: 'KLH' | 'THUÊ', receipt = false) {
  const previews = await Promise.all((['VEHICLE','IMPLEMENT'] as const).map(kind => previewFleetAssetImport(file, kind, complex, types, categories, ownership, true, receipt)));
  return previews.flat().filter(row => row.state !== 'other').sort((a,b) => a.id-b.id);
}
