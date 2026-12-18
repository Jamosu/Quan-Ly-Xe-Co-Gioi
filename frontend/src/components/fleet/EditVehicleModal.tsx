import { httpsLinkError } from '../../utils/documentLinks';
import { CreationIdentity } from '../../utils/fleetCodeSuggestion';
import { VehicleFuelHistory } from './VehicleFuelHistory';
import { VehicleMeterControl } from './VehicleMeterControl';
import { useCanPauseFleetAsset, usePermissions } from '../../store/usePermissions';
import { fleetProfileTechnicalStatus, useFleetStatusCatalog, vehicleStatusName } from '../../store/useFleetStatusCatalog';
import { fuelQuotaForMeter } from '../../../../backend/src/common/utils/fuel-quota-meter';
import { SelectText } from '../common/SelectText';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { SearchableSelect, SelectOption } from '../common/SearchableSelect';
import { apiClient, apiService } from '../../api/client';
import { fleetGroups } from '../../config/fleetCatalogs';
import { FleetProfileCatalogFields, useFleetProfileCatalogs, catalogOptions } from './FleetProfileCatalogFields';
import { FleetCatalogAttributes } from '../../config/fleetAttributeCatalogs';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { VehicleProfile, VehicleFilterOptions, VehicleTypeMaster } from '../../types';

import type { CatalogItem } from '../../data/catalogData';
import { driverManagementApi, type DriverManagementUnit } from '../../api/driverManagementApi';
import {
  Tag,
  Building2,
  Gauge,
  Fuel,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Save,
  X,
  Tractor,
  Layers,
  MapPin,
  FileSpreadsheet,
  RefreshCw,
} from 'lucide-react';

import { assetCodeConflict, assetCodeDisplay, receptionAgeError, receiptYearsUnchanged, receptionConditionValid, RECEPTION_CONDITION_LABEL } from '../../utils/fleetReception';
import { RentalFields } from './RentalFields';
import { isDailyVehicleWorking } from '../../utils/fleetAssets';
import { useAppStore } from '../../store/useAppStore';
import { RentalFields as RentalValues, rentalDay, newRentalError } from '../../utils/fleetRental';

interface EditVehicleModalProps {
  creationIdentity?: CreationIdentity;
  initialType?: VehicleTypeMaster;
  classification?: React.ReactNode;
  createDisabled?: boolean;
  defaultOwnership?: string;
  isOpen: boolean;
  onClose: () => void;
  vehicle: VehicleProfile | null;
  filterOptions: VehicleFilterOptions;
  onSuccess: (savedVehicle: VehicleProfile) => void;
  isCreate?: boolean;
  isAssignable?: boolean;
}

const vehicleEditStatus = (vehicle: VehicleProfile) => {
  if (isDailyVehicleWorking(vehicle)) return 'HOAT_DONG';
  const status = vehicle.rawStatus || ({ active: 'HOAT_DONG', standby: 'TAM_DUNG', maintenance: 'BAO_DUONG', repair: 'SUA_CHUA', workshop: 'DANG_XU_LY_XUONG', idle: 'CHO_PHAN_CONG' }[vehicle.status]);
  return status;
};

type EditTab = 'identity' | 'location' | 'technical' | 'status';

export const EditVehicleModal: React.FC<EditVehicleModalProps> = ({
  isOpen,
  onClose,
  vehicle,
  filterOptions: tableFilterOptions,
  onSuccess,
  isCreate = false,
  isAssignable = true,
  defaultOwnership = 'KLH',
  initialType,
  creationIdentity,
  classification,
  createDisabled = false,
}) => {
  useFleetStatusCatalog(state => state.names);
  const isCreateMode = isCreate || !vehicle;
  const profileCatalogs = useFleetProfileCatalogs(isOpen);
  const [masterTypes, setMasterTypes] = useState<VehicleTypeMaster[]>([]);
  const [mmtbCodes, setMmtbCodes] = useState<CatalogItem[]>([]);
  useEffect(() => { if (isOpen) void apiService.getVehicleTypes().then(setMasterTypes).catch(() => setErrorMessage('Không tải được danh mục chủng loại.')); }, [isOpen]);
  useEffect(() => { if (isOpen) void apiClient.get('/catalogs', { params: { type: 'MMTB_CODE' } }).then(response => setMmtbCodes(response.data?.data || response.data)).catch(() => setErrorMessage('Không tải được định mức chung theo mã MMTB.')); }, [isOpen]);
  const [attributes, setAttributes] = useState<FleetCatalogAttributes>({});
  useEffect(() => { if (isOpen) setAttributes({ ...(vehicle ? {} : { ownership: defaultOwnership }), ...vehicle?.catalogAttributes }); }, [vehicle, isOpen, defaultOwnership]);
  const [rental, setRental] = useState<RentalValues>({});
  useEffect(() => { if (isOpen) setRental({ rentalContractNumber: vehicle?.rentalContractNumber || '', rentalContractor: vehicle?.rentalContractor || '', rentalStartDate: rentalDay(vehicle?.rentalStartDate), rentalEndDate: rentalDay(vehicle?.rentalEndDate), rentalState: vehicle?.rentalState }); }, [vehicle, isOpen]);
  const [activeTab, setActiveTab] = useState<EditTab>('identity');
  const [saving, setSaving] = useState(false);
  const codeRequest = useRef(0);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusChangeReason, setStatusChangeReason] = useState('');
  const initialVehicleStatus = useRef('');
  const role = useAppStore(state => state.currentUser?.role);
  const groupCode = usePermissions(state => state.access?.groupCode);
  const canPause = useCanPauseFleetAsset();
  const canChangeQuota = role === 'SUPER_ADMIN' || groupCode === 'A03';
  const [quotaUrl, setQuotaUrl] = useState('');
  const [quotaReason, setQuotaReason] = useState('');
  useEffect(() => { setQuotaUrl(''); setQuotaReason(''); }, [isOpen, vehicle?.id]);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const catalogRegions = useScopeCatalog('REGION', isOpen);
  const complexCatalog = useScopeCatalog('COMPLEX', isOpen);
  const selectedComplex = useAppStore(state => state.selectedKLH);
  const [managementUnits, setManagementUnits] = useState<DriverManagementUnit[]>([]);

  // Sync with Backend Database on modal open
  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    const refreshUnits = () => driverManagementApi.getUnits({ level: 'TEAM', status: 'ACTIVE' })
      .then(items => { if (alive) setManagementUnits(items); })
      .catch(() => { if (alive) setManagementUnits([]); });
    void refreshUnits();
    window.addEventListener('focus', refreshUnits);
    return () => { alive = false; window.removeEventListener('focus', refreshUnits); };
  }, [isOpen]);

  // Form state
  const [formData, setFormData] = useState({
    // 1. Identity
    code: '',
    oldCode: '',
    bravoCode: '',
    assetCode: '',
    plate: '',
    name: '',
    purchaseCondition: '',
    supplier: '',
    companyOwner: '',
    contractStatus: '',

    // 2. Location & Assignment
    complexCode: selectedComplex === 'ALL' ? '' : selectedComplex,
    managementUnitId: '',
    regionCode: '',
    assignedUnitCode: '',
    currentLocationName: '',
    teamUnit: '',

    // 3. Technical Specs
    category: 'MAY_DAO',
    vehicleTypeId: undefined as number | undefined,
    assetGroup: '',
    manufacturer: '',
    modelName: '',
    origin: '',
    manufactureYear: undefined as number | undefined,
    powerHp: '',
    frameNumber: '',
    engineNumber: '',
    technicalSpecs: '',
    dimensions: '',
    productivity: '',

    // 4. Fuel & Status
    fuelQuotaRate: undefined as number | undefined,
    fuelQuotaUnit: 'L_PER_HOUR',
    fuelTankCapacity: undefined as number | undefined,
    status: 'CHO_PHAN_CONG',
    conditionStatus: 'Bình thường',
    totalMachineHours: undefined as number | undefined,
    odoKm: undefined as number | undefined,
    imageUrl: '',
    notes: '',
  });

  const filterOptions: VehicleFilterOptions = {
    ...tableFilterOptions,
    vehicleTypes: masterTypes.filter((type) => (type.active || type.id === vehicle?.vehicleTypeId) && type.isAssignable === isAssignable && (!isCreateMode || !formData.assetGroup || type.assetGroup === formData.assetGroup)).map((type) => ({ ...type, vehicleCount: type.vehicleCount || 0 })),
    manufacturers: profileCatalogs.manufacturers.filter((item) => item.active),
    models: profileCatalogs.models.filter((item) => item.active && (!formData.manufacturer || item.manufacturerName === formData.manufacturer)),
    origins: catalogOptions(profileCatalogs.items, 'VEHICLE_ORIGIN', vehicle?.origin).map((item) => item.value),
    purchaseConditions: catalogOptions(profileCatalogs.items, 'PURCHASE_CONDITION', vehicle?.purchaseCondition).map((item) => item.value),
    suppliers: catalogOptions(profileCatalogs.items, 'SUPPLIER', vehicle?.supplier).map((item) => item.value),
    companyOwners: catalogOptions(profileCatalogs.items, 'COMPANY_OWNER', vehicle?.companyOwner).map((item) => item.value),
  };
  useEffect(() => {
    if (vehicle) {
      const status = vehicleEditStatus(vehicle);
      initialVehicleStatus.current = status === 'HOAT_DONG' ? 'CHO_PHAN_CONG' : status;
      setStatusChangeReason('');
      setFormData({
        code: vehicle.internalCode || '',
        oldCode: vehicle.oldCode || '',
        bravoCode: vehicle.bravoCode || vehicle.assetCode || '',
        assetCode: vehicle.assetCode || '',
        plate: vehicle.plateNumber === 'Chưa gắn biển' ? '' : (vehicle.plateNumber || ''),
        name: vehicle.brandModel?.replace(/\s*\(.*\)$/, '') || vehicle.internalCode || '',
        purchaseCondition: vehicle.purchaseCondition || '',
        supplier: vehicle.supplier || '',
        companyOwner: vehicle.companyOwner || '',
        contractStatus: vehicle.contractStatus || '',

        complexCode: vehicle.complexCode || '',
        managementUnitId: vehicle.managementUnitId ? String(vehicle.managementUnitId) : '',
        regionCode: vehicle.regionCode || '',
        assignedUnitCode: vehicle.assignedUnitCode || vehicle.teamUnit || '',
        currentLocationName: vehicle.currentLocationName || '',
        teamUnit: vehicle.teamUnit || '',

        category: (vehicle.categoryCode as string) || 'MAY_DAO',
        vehicleTypeId: vehicle.vehicleTypeId,
        assetGroup: vehicle.assetGroup || '',
        manufacturer: vehicle.manufacturer || '',
        modelName: vehicle.modelName || '',
        origin: vehicle.origin || '',
        manufactureYear: vehicle.yearManufactured ? Number(vehicle.yearManufactured) : undefined,
        powerHp: vehicle.powerHp || '',
        frameNumber: vehicle.frameNumber || '',
        engineNumber: vehicle.engineNumber || '',
        technicalSpecs: vehicle.technicalSpecs || '',
        dimensions: vehicle.dimensions || '',
        productivity: vehicle.productivity || '',

        fuelQuotaRate: typeof vehicle.fuelQuotaRate === 'number' ? vehicle.fuelQuotaRate : undefined,
        fuelQuotaUnit: (vehicle.fuelQuotaUnit as string) || 'L_PER_HOUR',
        fuelTankCapacity: typeof vehicle.fuelTankCapacity === 'number' ? vehicle.fuelTankCapacity : undefined,
        status: initialVehicleStatus.current,
        conditionStatus: vehicle.conditionStatus || 'Bình thường',
        totalMachineHours: vehicle.currentEngineHours || 0,
        odoKm: vehicle.currentOdoKm || 0,
        imageUrl: vehicle.imageUrl || '',
        notes: vehicle.notes || '',
      });
      setErrorMessage(null);
      setSuccessMessage(null);
      setActiveTab('identity');
    } else if (isCreateMode) {
      setFormData({
        code: '',
        oldCode: '',
        bravoCode: '',
        assetCode: '',
        plate: '',
        name: '',
        purchaseCondition: '',
        supplier: '',
        companyOwner: '',
        contractStatus: '',

        complexCode: selectedComplex === 'ALL' ? '' : selectedComplex,
        managementUnitId: '',
        regionCode: '',
        assignedUnitCode: '',
        currentLocationName: '',
        teamUnit: '',

        category: initialType?.category || 'MAY_DAO',
        vehicleTypeId: initialType?.id,
        assetGroup: initialType?.assetGroup || '',
        manufacturer: '',
        modelName: '',
        origin: '',
        manufactureYear: undefined,
        powerHp: '',
        frameNumber: '',
        engineNumber: '',
        technicalSpecs: '',
        dimensions: '',
        productivity: '',

        fuelQuotaRate: undefined,
        fuelQuotaUnit: 'L_PER_HOUR',
        fuelTankCapacity: undefined,
        status: 'CHO_PHAN_CONG',
        conditionStatus: 'Bình thường',
        totalMachineHours: 0,
        odoKm: 0,
        imageUrl: '',
        notes: '',
      });
      setErrorMessage(null);
      setSuccessMessage(null);
      setActiveTab('identity');
    }
  }, [vehicle, isCreateMode, isOpen]);

  useEffect(() => {
    if (!isOpen || !isCreateMode || (!classification && !initialType)) return;
    codeRequest.current++;
    setGeneratingCode(false);
    setFormData(previous => ({ ...previous, vehicleTypeId: initialType?.id, assetGroup: initialType?.assetGroup || '', category: initialType?.category || '', code: '' }));
    if (!creationIdentity && initialType?.category) void fetchNextCode(initialType.category, initialType.id, 'CHT');
  }, [isOpen, isCreateMode, initialType]);

  useEffect(() => {
    if (!isOpen || !isCreateMode || !creationIdentity) return;
    codeRequest.current++;
    setGeneratingCode(false);
    setFormData(previous => ({ ...previous, name: creationIdentity.name, code: creationIdentity.code }));
  }, [isOpen, isCreateMode, creationIdentity?.name, creationIdentity?.code, initialType?.id]);

  const personnelUnit = managementUnits.find(unit => unit.id === vehicle?.managementUnitId);
  const depotOptions = (personnelUnit?.depots || []).map(link => link.depot).filter(depot => depot.active);
  const depotLocations = [...new Set([...depotOptions.map(depot => depot.name), ...(filterOptions.locations || []), formData.currentLocationName].filter(Boolean))];

  const fetchNextCode = async (category: string, vehicleTypeId?: number, unit?: string) => {
    const request = ++codeRequest.current;
    try {
      setGeneratingCode(true);
      const res = await apiService.getNextVehicleCode(category, vehicleTypeId, unit);
      if (request === codeRequest.current && res?.code) {
        setFormData((prev) => ({ ...prev, code: res.code }));
      }
    } catch (err) {
      console.error('Failed to auto generate code:', err);
    } finally {
      if (request === codeRequest.current) setGeneratingCode(false);
    }
  };

  const handleChange = (field: string, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const availableComplexes = (complexCatalog || []).map(row => ({ value: row.code, label: row.name }));
  if (vehicle?.complexCode && !availableComplexes.some(option => option.value === vehicle.complexCode))
    availableComplexes.unshift({ value: vehicle.complexCode, label: vehicle.complexCode });

  // Handle Complex Change: auto reset/cascade Region and Unit dynamically
  const handleComplexChange = (newComplex: string) => {
    setFormData(prev => ({ ...prev, complexCode: newComplex, regionCode: '', assignedUnitCode: '' }));
  };

  // Handle Region Change: auto reset assigned unit
  const handleRegionChange = (newRegion: string) => {
    setFormData((prev) => ({
      ...prev,
      regionCode: newRegion,
      assignedUnitCode: '',
    }));
  };

  // Dynamic Regions filtered by selected Complex: reads 100% from Database records
  const availableRegions = useMemo<SelectOption[]>(() => {
    const complex = (formData.complexCode || '').toUpperCase();
    if (!complex) return [];

    const regionMap = new Map<string, string>();

    // 1. Add all regions from the database
    catalogRegions?.forEach((r) => {
      if (r.status === 'HOAT_DONG' && !r.metadataJson?.retiredBy && (r.parentCode || '').toUpperCase() === complex && r.code) {
        const code = r.metadataJson?.vehicleRegionCode || r.code;
        regionMap.set(code.toUpperCase(), r.name || `Khu vực ${code}`);
      }
    });

    return Array.from(regionMap.entries()).map(([code, name]) => ({
      value: code,
      label: name.startsWith(code) ? name : `${code} - ${name}`,
    }));
  }, [formData.complexCode, catalogRegions]);

  // Đội sử dụng lấy từ nguồn chuẩn DriverManagementUnit.
  const availableUnits = useMemo<SelectOption[]>(() => {
    return managementUnits.map((item) => ({ value: item.code, label: `${item.code} · ${item.name}` }));
  }, [managementUnits]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isCreateMode && !availableComplexes.some(option => option.value === formData.complexCode)) {
      setErrorMessage('Chọn Khu liên hợp trong danh mục.');
      setActiveTab('identity');
      return;
    }

    const imageUrl = formData.imageUrl.trim();
    if (imageUrl && imageUrl !== vehicle?.imageUrl && httpsLinkError(imageUrl)) {
      setErrorMessage('Dán liên kết HTTPS của ảnh thiết bị.');
      setActiveTab('status');
      return;
    }

    if (!formData.code.trim()) {
      setErrorMessage('Vui lòng nhập "Mã MMTB mới" tại Tab 1 (Định danh & Sở hữu).');
      setActiveTab('identity');
      return;
    }

    if (!formData.name.trim()) {
      setErrorMessage('Vui lòng nhập "Tên thiết bị MMTB" tại Tab 1 (Định danh & Sở hữu).');
      setActiveTab('identity');
      return;
    }

    if (!formData.category) {
      setErrorMessage('Vui lòng chọn "Chủng loại xe" tại Tab 1 (Định danh & Sở hữu).');
      setActiveTab('identity');
      return;
    }
    if (isCreateMode && (createDisabled || !formData.vehicleTypeId)) {
      setErrorMessage('Vui lòng chọn loại Xe/MMTB từ danh mục để hồ sơ nằm trong đúng danh sách.');
      setActiveTab('identity');
      return;
    }

    const quotaHour = attributes.fuelQuotaHour ?? String(fuelQuotaForMeter(vehicle, 'HOURS') ?? '');
    const quotaKm = attributes.fuelQuotaKm ?? String(fuelQuotaForMeter(vehicle, 'KM') ?? '');
    if (quotaHour.trim() !== '' && quotaKm.trim() !== '') { setErrorMessage('Mỗi xe chỉ được có một định mức: lít/giờ hoặc lít/km. Xóa định mức đang có trước khi nhập loại còn lại.'); setActiveTab('status'); return; }
    const quotaChanged = !isCreateMode && (['fuelQuotaHour', 'fuelQuotaKm'].some(key => attributes[key as keyof FleetCatalogAttributes] !== undefined && (!Object.prototype.hasOwnProperty.call(vehicle?.catalogAttributes || {}, key) || String(attributes[key as keyof FleetCatalogAttributes] ?? '') !== String(vehicle?.catalogAttributes?.[key as keyof FleetCatalogAttributes] ?? ''))) || String(formData.fuelQuotaRate ?? '') !== String(vehicle?.fuelQuotaRate ?? ''));
    if (quotaChanged && (!canChangeQuota || !quotaUrl.trim() || !!httpsLinkError(quotaUrl) || !quotaReason.trim())) { setErrorMessage('Chuyên viên Ban Cơ giới cần link HTTPS của biên bản và lý do khi sửa định mức.'); setActiveTab('status'); return; }
    const yearError = !isCreateMode && receiptYearsUnchanged(attributes, vehicle?.catalogAttributes) ? '' : receptionAgeError(attributes, formData.purchaseCondition, formData.manufactureYear, !!formData.purchaseCondition && (isCreateMode || formData.purchaseCondition !== (vehicle?.purchaseCondition || '')));
    if (yearError) { setErrorMessage(yearError); setActiveTab('identity'); return; }

    const resolvedUnit = managementUnits.find(
      (item) => item.code === formData.assignedUnitCode || String(item.id) === formData.managementUnitId || item.name === formData.assignedUnitCode
    );

    try {
      if (isCreateMode && attributes.ownership === 'THUÊ') { const message = newRentalError(rental); if (message) { setErrorMessage(message); setActiveTab('identity'); return; } }
      setSaving(true);
      setErrorMessage(null);


      // Clean payload for backend
      const payload: Record<string, any> = {
        code: formData.code.trim().toUpperCase(),
        oldCode: formData.oldCode.trim() || undefined,
        ...(!assetCodeConflict(vehicle || {}) && formData.bravoCode.trim() !== (vehicle?.bravoCode || vehicle?.assetCode || '').trim() ? { bravoCode: formData.bravoCode.trim(), assetCode: formData.bravoCode.trim() } : {}),
        plate: formData.plate.trim() || undefined,
        name: formData.name.trim(),
        purchaseCondition: formData.purchaseCondition.trim() || (isCreateMode ? undefined : null),
        supplier: formData.supplier.trim() || undefined,
        companyOwner: formData.companyOwner.trim() || undefined,
        contractStatus: attributes.ownership !== vehicle?.catalogAttributes?.ownership || attributes.contractStatus !== vehicle?.catalogAttributes?.contractStatus
          ? attributes.contractStatus ?? vehicle?.contractStatus ?? null
          : vehicle?.contractStatus ?? null,
        catalogAttributes: isCreateMode ? { ...attributes, ownership: defaultOwnership } : attributes,
        ...(attributes.ownership === 'THUÊ' ? Object.fromEntries(Object.entries(rental).filter(([key, value]) => key === 'rentalContractNumber' || !!value)) : {}),

        unit: resolvedUnit?.complexCode || formData.complexCode || undefined,
        complexCode: resolvedUnit?.complexCode || formData.complexCode || undefined,
        regionCode: !isCreateMode && !vehicle?.managementUnitId && !vehicle?.assignedUnitCode ? formData.regionCode.trim() || undefined : undefined,
        assignedUnitCode: undefined,
        managementUnitId: undefined,
        ...(!isCreateMode && formData.currentLocationName !== (vehicle?.currentLocationName || '') ? {
          currentLocationName: formData.currentLocationName.trim(),
          homeDepotId: depotOptions.find(depot => depot.name === formData.currentLocationName)?.id ?? null,
        } : {}),

        category: formData.category,
        vehicleTypeId: formData.vehicleTypeId ? Number(formData.vehicleTypeId) : undefined,
        assetGroup: formData.assetGroup.trim() || undefined,
        manufacturer: formData.manufacturer.trim() || undefined,
        modelName: formData.modelName.trim() || undefined,
        origin: formData.origin.trim() || undefined,
        manufactureYear: formData.manufactureYear ? Number(formData.manufactureYear) : undefined,
        powerHp: formData.powerHp.trim() || undefined,
        frameNumber: formData.frameNumber.trim() || undefined,
        engineNumber: formData.engineNumber.trim() || undefined,
        technicalSpecs: formData.technicalSpecs.trim() || undefined,
        dimensions: formData.dimensions.trim() || undefined,
        productivity: formData.productivity.trim(),

        fuelQuotaRate: formData.fuelQuotaRate !== undefined && formData.fuelQuotaRate !== null && !isNaN(Number(formData.fuelQuotaRate)) ? Number(formData.fuelQuotaRate) : isCreateMode ? undefined : null,
        fuelQuotaUnit: formData.fuelQuotaUnit,
        fuelTankCapacity: formData.fuelTankCapacity !== undefined && formData.fuelTankCapacity !== null && !isNaN(Number(formData.fuelTankCapacity)) ? Number(formData.fuelTankCapacity) : isCreateMode ? undefined : null,
        status: isCreateMode ? 'CHO_PHAN_CONG'
          : formData.status === initialVehicleStatus.current ? undefined : formData.status,
        statusChangeReason: !isCreateMode && formData.status !== initialVehicleStatus.current ? statusChangeReason.trim() : undefined,
        conditionStatus: formData.status !== initialVehicleStatus.current && formData.status === 'SUA_CHUA' ? 'Hư hỏng'
            : isCreateMode || formData.conditionStatus !== (vehicle?.conditionStatus || 'Bình thường') ? formData.conditionStatus.trim() || undefined : undefined,
        totalMachineHours: isCreateMode && formData.totalMachineHours != null ? Number(formData.totalMachineHours) : undefined,
        odoKm: isCreateMode && formData.odoKm != null ? Number(formData.odoKm) : undefined,
        imageUrl: imageUrl || undefined,
        notes: formData.notes.trim() || (isCreateMode ? undefined : null),
      };

      if (isCreateMode) {
        const created = await apiService.createVehicle(payload);
        setSuccessMessage('Đã thêm mới hồ sơ phương tiện thành công!');
        setTimeout(() => {
          onSuccess(created);
          onClose();
        }, 700);
      } else {
        delete payload.unit;
        const updated = quotaChanged ? await apiService.updateVehicle(vehicle!.id, payload, { documentUrl: quotaUrl.trim(), reason: quotaReason, expectedUpdatedAt: vehicle!.updatedAt || '' }) : await apiService.updateVehicle(vehicle!.id, payload);
        setSuccessMessage('Đã cập nhật thông tin phương tiện thành công!');
        setTimeout(() => {
          onSuccess(updated);
          onClose();
        }, 700);
      }
    } catch (err: any) {
      console.error('Save vehicle error:', err);
      let rawMsg = err.response?.data?.message || err.message || 'Không thể lưu thông tin vào cơ sở dữ liệu.';
      if (Array.isArray(rawMsg)) {
        rawMsg = rawMsg
          .map((m: string) => {
            if (m.includes('unit must be one of') || m.includes('Đơn vị quản lý')) {
              return 'Đơn vị quản lý (unit) không hợp lệ';
            }
            if (m.includes('code should not be empty') || m.includes('code must be')) {
              return 'Mã MMTB mới không được để trống (Tab 1)';
            }
            if (m.includes('name should not be empty') || m.includes('name must be')) {
              return 'Tên thiết bị MMTB không được để trống (Tab 1)';
            }
            if (m.includes('category must be')) {
              return 'Chủng loại phương tiện không hợp lệ (Tab 1)';
            }
            return m;
          })
          .join(' • ');
      }
      setErrorMessage(rawMsg);
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;
  const rentalFields = attributes.ownership === 'THUÊ' && <RentalFields value={rental} onChange={setRental} required={isCreateMode} requireContractNumber={isCreateMode} />;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isCreateMode ? 'Thêm Xe/MMTB' : `Cập nhật Xe/MMTB: ${vehicle?.internalCode}`}
      subtitle={isCreateMode ? (defaultOwnership === 'THUÊ' ? 'Xe thuê · Chưa phân bổ' : 'Xe thuộc khu liên hợp · Chưa phân bổ') : 'Cập nhật hồ sơ; thay đổi đơn vị qua Phân bổ & Điều chuyển'}
      size={isCreateMode ? '3xl' : 'xl'}
      footer={
        <div className="flex items-center justify-between w-full">
          <div className="text-xs text-slate-500 font-medium">
            {isCreateMode ? (
              <span className="hidden sm:inline"><span className="text-rose-600">*</span> Thông tin bắt buộc</span>
            ) : (
              <>Mã ID hệ thống: <span className="font-mono font-bold text-slate-700">{vehicle?.id}</span></>
            )}
          </div>
          <div className="flex items-center gap-2 whitespace-nowrap">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
              className="h-9 px-4 text-sm font-bold"
            >
              Hủy bỏ
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              icon={saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              disabled={saving || (isCreateMode && (createDisabled || generatingCode))}
              className="h-9 px-4 text-sm font-bold bg-[#15803d] hover:bg-[#166534] text-white shadow-md inline-flex items-center gap-1.5"
            >
              {saving ? 'Đang lưu...' : isCreateMode ? 'Thêm mới phương tiện' : 'Lưu thay đổi'}
            </Button>
          </div>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className={isCreateMode ? 'fleet-create-form space-y-3' : 'space-y-4'}>
        {classification && <fieldset disabled={saving}>{classification}</fieldset>}
        {vehicle?.catalogAttributes?.classificationReview && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Chờ đối chiếu phân loại: {vehicle.catalogAttributes.classificationReview}</p>}
        {/* Alerts */}
        {errorMessage && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="fleet-profile-tabs flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1">
          {[
            { key: 'identity', label: 'Định danh & Sở hữu', icon: Tag },
            { key: 'location', label: 'Khu vực & Phân bổ', icon: Building2 },
            { key: 'technical', label: 'Kỹ thuật & Động cơ', icon: Gauge },
            { key: 'status', label: 'Nhiên liệu & Trạng thái', icon: Fuel },
          ].filter(tab => !isCreateMode || tab.key !== 'location').map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveTab(tab.key as EditTab)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${active
                    ? 'bg-white text-emerald-800 shadow-xs ring-1 ring-slate-200/70'
                    : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                  }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab Contents Container: Cố định min-height */}
        <div className={isCreateMode ? "vehicle-profile-fields" : "vehicle-profile-fields min-h-[380px] pt-1"}>
          {/* TAB 1: ĐỊNH DANH & SỞ HỮU */}
          {activeTab === 'identity' && (
            <div className={creationIdentity ? "fleet-identifiers grid gap-3 sm:grid-cols-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"}>
              {isCreateMode && <>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Khu liên hợp <span className="text-rose-500">*</span></label>
                  <SearchableSelect ariaLabel="Khu liên hợp"
                    value={formData.complexCode}
                    disabled={!isCreateMode && (!!vehicle?.managementUnitId || !!vehicle?.assignedUnitCode)}
                    onChange={(val) => handleComplexChange(val)}
                    options={availableComplexes}
                    placeholder="Chọn khu liên hợp"
                    emptyOptionLabel="-- Chọn khu liên hợp --"
                    heightClass="h-9"
                  />
                </div>

                {!classification && !initialType && <label className="block text-xs font-semibold text-slate-600">Nhóm Xe/MMTB *<SearchableSelect ariaLabel="Nhóm Xe/MMTB" value={formData.assetGroup} emptyValue="" options={fleetGroups(profileCatalogs.items.filter(item => item.type === 'VEHICLE_GROUP' && item.status === 'HOAT_DONG')).map(item => ({ value: item.code, label: item.name }))} onChange={value => setFormData(previous => ({ ...previous, assetGroup: value, vehicleTypeId: undefined, code: '' }))} /></label>}
              </>}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                    Mã MMTB mới <span className="text-rose-500">*</span>
                  </label>
                  {isCreateMode && (!creationIdentity || !!creationIdentity.code) && (
                    <button
                      type="button"
                      disabled={!formData.vehicleTypeId || generatingCode || (!!creationIdentity && !creationIdentity.code)}
                      onClick={() => creationIdentity ? handleChange('code', creationIdentity.code) : void fetchNextCode(formData.category, formData.vehicleTypeId, formData.teamUnit || formData.assignedUnitCode)}
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 hover:text-emerald-800 hover:underline"
                      title={creationIdentity ? "Điền lại mã nhỏ nhất còn trống theo tên đã chọn" : "Tự động tạo mã tiếp theo theo chủng loại xe"}
                    >
                      <RefreshCw className={`h-2.5 w-2.5 ${generatingCode ? 'animate-spin' : ''}`} />
                      {creationIdentity ? 'Gợi ý' : 'Tự sinh mã'}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    aria-label="Mã MMTB mới"
                    value={formData.code}
                    onChange={(e) => handleChange('code', e.target.value)}
                    placeholder="VD: CHT-MĐA-071"
                    className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono font-bold text-slate-900 outline-none focus:border-primary focus:bg-white"
                    required
                  />
                </div>
              </div>

              {(!isCreateMode || (!classification && !initialType)) && (
                <div>
                  <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                    Chủng loại xe
                  </label>
                  <SearchableSelect
                    value={formData.vehicleTypeId ? String(formData.vehicleTypeId) : ''}
                    disabled={isCreateMode && !formData.assetGroup}
                    onChange={(typeIdStr) => {
                      const typeId = typeIdStr ? Number(typeIdStr) : undefined;
                      const matched = filterOptions.vehicleTypes.find((t) => t.id === typeId);
                      const newCategory = matched?.category || formData.category;
                      handleChange('vehicleTypeId', typeId);
                      if (matched?.assetGroup) handleChange('assetGroup', matched.assetGroup);
                      if (matched?.category) handleChange('category', matched.category);
                      if (isCreateMode) {
                        void fetchNextCode(newCategory, typeId, formData.teamUnit || formData.assignedUnitCode);
                      }
                    }}
                    options={filterOptions.vehicleTypes.map((t) => ({
                      value: String(t.id),
                      label: t.name,
                      subLabel: t.assetGroup,
                    }))}
                    placeholder="Chọn loại xe..."
                    emptyOptionLabel="-- Chọn chủng loại xe --"
                    heightClass="h-9"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Mã MMTB cũ
                </label>
                <input
                  type="text"
                  aria-label="Mã MMTB cũ"
                  value={formData.oldCode}
                  onChange={(e) => handleChange('oldCode', e.target.value)}
                  placeholder="VD: MĐ-012"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono text-slate-900 outline-none focus:border-primary focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Mã tài sản (Bravo)
                </label>
                <input
                  type="text"
                  aria-label="Mã tài sản (Bravo)"
                  readOnly={assetCodeConflict(vehicle || {})}
                  value={assetCodeConflict(vehicle || {}) ? assetCodeDisplay(vehicle!) : formData.bravoCode}
                  onChange={(e) => handleChange('bravoCode', e.target.value)}
                  placeholder={isCreateMode ? "ATT-A23-0025" : "VD: ATT-A23-0025"}
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono text-slate-900 outline-none focus:border-primary focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Biển số xe / Đăng ký
                </label>
                <input
                  type="text"
                  aria-label="Biển số xe / Đăng ký"
                  value={formData.plate}
                  onChange={(e) => handleChange('plate', e.target.value)}
                  placeholder="VD: 70C-12345"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono font-bold text-slate-900 outline-none focus:border-primary focus:bg-white"
                />
              </div>

              {!creationIdentity && <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Tên thiết bị MMTB <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => handleChange('name', e.target.value)}
                  placeholder="VD: Máy đào KOBELCO SK200-08 gàu 0.9m3"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-900 outline-none focus:border-primary focus:bg-white"
                  required
                />
              </div>}


            </div>
          )}

          {activeTab === 'identity' && creationIdentity?.name.trim() && <p role="status" className="mt-1.5 text-xs text-slate-500">{creationIdentity.reason}</p>}
          {activeTab === 'identity' && isCreateMode && rentalFields}
          {activeTab === 'identity' && <FleetProfileCatalogFields workItems={(masterTypes.find(type => type.id === formData.vehicleTypeId) || (initialType?.id === formData.vehicleTypeId ? initialType : undefined))?.allowedWorkItems} items={profileCatalogs.items} value={attributes} onChange={setAttributes} creating={isCreateMode} legacyContractStatus={vehicle?.contractStatus} purchaseCondition={formData.purchaseCondition} manufactureYear={formData.manufactureYear} rentalStartDate={attributes.ownership === 'THUÊ' ? rental.rentalStartDate : undefined} reception={<>
            <div>
              <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                {RECEPTION_CONDITION_LABEL}
              </label>
              <SearchableSelect
                value={receptionConditionValid(formData.purchaseCondition) ? formData.purchaseCondition : ''}
                onChange={(val) => { handleChange('purchaseCondition', val); if (val !== formData.purchaseCondition) setAttributes(previous => ({ ...previous, usedYearsAtReception: '' })); }}
                ariaLabel={RECEPTION_CONDITION_LABEL}
                options={catalogOptions(profileCatalogs.items, 'PURCHASE_CONDITION', formData.purchaseCondition)}
                placeholder="Chọn tình trạng khi tiếp nhận..."
                emptyOptionLabel="-- Chọn tình trạng --"
                heightClass="h-9"
              />
            </div>

            {attributes.ownership !== 'THUÊ' && (
              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Nhà cung cấp mua sắm
                </label>
                <SearchableSelect
                  ariaLabel="Nhà cung cấp mua sắm"
                  value={formData.supplier}
                  onChange={(val) => handleChange('supplier', val)}
                  options={catalogOptions(profileCatalogs.items, 'SUPPLIER', formData.supplier)}
                  placeholder="Chọn nhà cung cấp..."
                  emptyOptionLabel="-- Chọn nhà cung cấp --"
                  heightClass="h-9"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                Pháp nhân sở hữu
              </label>
              <SearchableSelect
                ariaLabel="Pháp nhân sở hữu"
                value={formData.companyOwner}
                onChange={(val) => handleChange('companyOwner', val)}
                options={catalogOptions(profileCatalogs.items, 'COMPANY_OWNER', formData.companyOwner)}
                placeholder="Chọn pháp nhân..."
                emptyOptionLabel="-- Chọn pháp nhân --"
                heightClass="h-9"
              />
            </div>
          </>} />}
          {activeTab === 'identity' && !isCreateMode && rentalFields}
          {profileCatalogs.error && <p role="alert" className="text-xs text-rose-700">{profileCatalogs.error}</p>}
          {/* TAB 2: KHU VỰC & PHÂN BỔ */}
          {!isCreateMode && activeTab === 'location' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 pt-1">
              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Khu liên hợp
                </label>
                <SearchableSelect
                  value={formData.complexCode}
                  disabled={!isCreateMode && (!!vehicle?.managementUnitId || !!vehicle?.assignedUnitCode)}
                  onChange={(val) => handleComplexChange(val)}
                  options={availableComplexes}
                  placeholder="Chọn khu liên hợp"
                  emptyOptionLabel="-- Chọn khu liên hợp --"
                  heightClass="h-9"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Khu vực địa lý
                </label>
                <SearchableSelect
                  value={formData.regionCode}
                  disabled={!isCreateMode && (!!vehicle?.managementUnitId || !!vehicle?.assignedUnitCode)}
                  onChange={(val) => handleRegionChange(val)}
                  options={availableRegions}
                  placeholder="Chọn khu vực (DP, LP, AD...)"
                  emptyOptionLabel="-- Bỏ chọn khu vực --"
                  heightClass="h-9"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Đơn vị sử dụng hiện tại
                </label>
                <SearchableSelect
                  value={formData.assignedUnitCode}
                  disabled
                  onChange={(val) => {
                    const selected = managementUnits.find((item) => item.code === val || String(item.id) === val || item.name === val);
                    setFormData((prev) => ({
                      ...prev,
                      assignedUnitCode: selected?.code || val,
                      managementUnitId: selected ? String(selected.id) : prev.managementUnitId,
                      complexCode: selected?.complexCode || prev.complexCode,
                    }));
                  }}
                  options={availableUnits}
                  placeholder="Chọn đơn vị sử dụng..."
                  emptyOptionLabel="-- Bỏ chọn đơn vị --"
                  heightClass="h-9"
                />
                <p className="mt-2 text-xs text-slate-500">{isCreateMode ? 'Hồ sơ mới chưa phân bổ.' : 'Đơn vị được cập nhật sau khi hoàn tất giao nhận.'} <a href="/doi-xe/phan-xe" className="font-semibold text-emerald-700 underline">Mở Phân bổ & Điều chuyển</a></p>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Địa chỉ (Nơi tập kết)
                </label>
                <SearchableSelect
                  value={formData.currentLocationName}
                  onChange={(val) => handleChange('currentLocationName', val)}
                  options={depotLocations.map(name => ({ value: name, label: name }))}
                  placeholder="Chọn hoặc tìm nơi tập kết..."
                  emptyOptionLabel="-- Chọn nơi tập kết --"
                  heightClass="h-9"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Nhân sự quản lý
                </label>
                <input
                  type="text"
                  aria-label="Nhân sự quản lý"
                  value={personnelUnit ? personnelUnit.responsibleEmployee?.fullName ?? personnelUnit.managerName ?? '' : vehicle?.managerName || ''}
                  readOnly
                  placeholder="Chưa phân công"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 outline-none focus:border-primary focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Số liên lạc (Zalo / SĐT)
                </label>
                <input
                  type="text"
                  aria-label="Số liên lạc (Zalo / SĐT)"
                  value={personnelUnit ? personnelUnit.responsibleEmployee ? personnelUnit.responsibleEmployee.phone ?? '' : personnelUnit.managerPhone ?? '' : vehicle?.managerPhone || ''}
                  readOnly
                  placeholder="Chưa có SĐT"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 outline-none focus:border-primary focus:bg-white"
                />
              </div>
              <p className="text-xs text-slate-500 sm:col-span-2 lg:col-span-3">
                Nhân sự và SĐT lấy theo đơn vị sử dụng. <a href="/danh-muc/co-cau-don-vi?tab=managers" target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-700 underline">Cập nhật tại Nhân sự phụ trách</a>
              </p>
            </div>
          )}

          {/* TAB 3: KỸ THUẬT & ĐỘNG CƠ */}
          {activeTab === 'technical' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 pt-1">


              {!isCreateMode && (
                <div>
                  <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                    Nhóm tài sản
                  </label>
                  <SelectText
                    disabled={isCreateMode}
                    value={formData.assetGroup}
                    onChange={value => handleChange('assetGroup', value)}
                    className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 outline-none focus:border-primary focus:bg-white"
                  >
                    <option value="">-- Chưa phân nhóm --</option>
                    {fleetGroups(profileCatalogs.items.filter(item => item.type === 'VEHICLE_GROUP' && (item.status === 'HOAT_DONG' || item.code === formData.assetGroup))).map((g) => (
                      <option key={g.code} value={g.code}>{g.name}</option>
                    ))}
                  </SelectText>
                </div>
              )}

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Hãng / Nhãn hiệu
                </label>
                <SearchableSelect
                  value={formData.manufacturer}
                  onChange={(val) => handleChange('manufacturer', val)}
                  options={filterOptions.manufacturers.map((mf) => {
                    const name = typeof mf === 'object' ? (mf as any).name : String(mf);
                    return { value: name, label: name };
                  })}
                  placeholder="Chọn hoặc nhập hãng"
                  emptyOptionLabel="-- Bỏ chọn hãng --"
                  heightClass="h-9"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Model kiểu loại
                </label>
                <SearchableSelect
                  value={formData.modelName}
                  onChange={(val) => handleChange('modelName', val)}
                  options={filterOptions.models.map((m) => {
                    const name = typeof m === 'object' ? (m as any).name : String(m);
                    return { value: name, label: name };
                  })}
                  placeholder="Chọn hoặc nhập model"
                  emptyOptionLabel="-- Bỏ chọn model --"
                  heightClass="h-9"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Xuất xứ / Quốc gia
                </label>
                <SearchableSelect
                  value={formData.origin}
                  onChange={(val) => handleChange('origin', val)}
                  options={filterOptions.origins.map((orig) => {
                    const name = typeof orig === 'object' ? (orig as any).name : String(orig);
                    return { value: name, label: name };
                  })}
                  placeholder="Chọn hoặc nhập xuất xứ"
                  emptyOptionLabel="-- Bỏ chọn xuất xứ --"
                  heightClass="h-9"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Năm sản xuất
                </label>
                <input
                  type="number"
                  min="1950"
                  max="2035"
                  value={formData.manufactureYear || ''}
                  onChange={(e) => handleChange('manufactureYear', e.target.value ? Number(e.target.value) : undefined)}
                  placeholder="VD: 2022"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono font-bold text-slate-900 outline-none focus:border-primary focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Công suất động cơ
                </label>
                <input
                  type="text"
                  value={formData.powerHp}
                  onChange={(e) => handleChange('powerHp', e.target.value)}
                  placeholder="VD: 140 HP / 110 kW"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 outline-none focus:border-primary focus:bg-white"
                />
              </div>

              <label className="block text-sm font-semibold text-slate-600">Năng suất định mức
                <input aria-label="Năng suất định mức" type="text" maxLength={191} value={formData.productivity} onChange={e => handleChange('productivity', e.target.value)} placeholder="Ví dụ: 4 ha/8h hoặc 50 buồng/giờ" className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm" />
                {!isCreateMode && <span className="mt-1 block text-xs font-normal">Đối chiếu theo đơn vị trong nhật ký. Bản ghi cũ giữ định mức đã lưu.</span>}
              </label>
              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Số khung (VIN)
                </label>
                <input
                  type="text"
                  value={formData.frameNumber}
                  onChange={(e) => handleChange('frameNumber', e.target.value)}
                  placeholder="VD: SK200-88899"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono text-slate-900 outline-none focus:border-primary focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Số máy (Engine No)
                </label>
                <input
                  type="text"
                  value={formData.engineNumber}
                  onChange={(e) => handleChange('engineNumber', e.target.value)}
                  placeholder="VD: J05E-123456"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono text-slate-900 outline-none focus:border-primary focus:bg-white"
                />
              </div>
              {isCreateMode && <>
                <label>Kích thước (dài × rộng × cao)
                  <input type="text" maxLength={191} value={formData.dimensions} placeholder="VD: 7.235 × 2.496 × 3.351 mm" onChange={e => handleChange("dimensions", e.target.value)} className="mt-1 w-full border border-slate-200" />
                </label>
                <label className="col-span-full">Thông số kỹ thuật
                  <textarea rows={2} value={formData.technicalSpecs} placeholder="Tải trọng, dung tích, cấu hình hoặc thông số khác" onChange={e => handleChange("technicalSpecs", e.target.value)} className="mt-1 w-full border border-slate-200 p-2" />
                </label>
              </>}
            </div>
          )}

          {/* TAB 4: NHIÊN LIỆU & TRẠNG THÁI */}
          {activeTab === 'status' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 pt-1">
              {([['fuelQuotaHour', 'Định mức theo giờ (Lít/h)'], ['fuelQuotaKm', 'Định mức theo km (Lít/km)']] as const).map(([key, label]) => {
                const values = { fuelQuotaHour: attributes.fuelQuotaHour ?? String(fuelQuotaForMeter(vehicle, 'HOURS') ?? ''), fuelQuotaKm: attributes.fuelQuotaKm ?? String(fuelQuotaForMeter(vehicle, 'KM') ?? '') };
                const other = key === 'fuelQuotaHour' ? 'fuelQuotaKm' : 'fuelQuotaHour';
                const locked = values[other].trim() !== '' && values[key].trim() === '';
                return <div key={key}>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600" htmlFor={key}>{label}</label>
                <input id={key} disabled={(!isCreateMode && !canChangeQuota) || locked} type="text" inputMode="decimal" value={values[key]} onChange={event => setAttributes({ ...attributes, ...values, [key]: event.target.value.replace(',', '.') })} placeholder="Để trống nếu không áp dụng" className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs outline-none focus:border-primary focus:bg-white disabled:cursor-not-allowed disabled:opacity-50" />
                <p className="mt-1 text-xs text-slate-500">{locked ? 'Xóa giá trị ở ô còn lại để nhập.' : isCreateMode ? (key === 'fuelQuotaHour' ? 'Chỉ nhập một định mức theo giờ hoặc km.' : 'Số 0 vẫn được tính là đã nhập.') : 'Chỉ dùng một loại định mức. Số 0 vẫn được tính là đã nhập.'}</p>
              </div>; })}
              {!isCreateMode && <div className="space-y-2 rounded-xl border border-emerald-200 p-3 sm:col-span-3">
                <h3 className="text-sm font-bold">Minh chứng thay đổi định mức nhiên liệu</h3>
                <p className="text-xs text-slate-500">Ban Cơ giới cần minh chứng khi đổi định mức. Mức mới áp dụng khi lưu.</p>
                {canChangeQuota && <>
                  <label className="block text-xs font-semibold">Lý do / Nội dung kiểm tra<textarea aria-label="Lý do thay đổi định mức" maxLength={2000} value={quotaReason} onChange={e => setQuotaReason(e.target.value)} className="mt-1 min-h-16 w-full rounded-xl border p-2" /></label>
                  <label className="block text-xs font-semibold">Liên kết HTTPS của biên bản<input aria-label="Đường dẫn minh chứng định mức" type="url" maxLength={2048} value={quotaUrl} onChange={e => setQuotaUrl(e.target.value)} placeholder="https://..." className="mt-1 block w-full min-w-0 rounded-xl border p-3 text-base font-normal" /><span className="mt-1 block text-xs font-normal text-slate-500">Cấp quyền xem cho người kiểm tra hồ sơ.</span></label>
                </>}
                <VehicleFuelHistory vehicleId={Number(String(vehicle?.id).replace(/\D/g, ''))} />
              </div>}
              {formData.fuelQuotaUnit === 'L_PER_HA' && <label className="text-xs text-slate-600">Định mức theo diện tích (Lít/ha)
                <input aria-label="Định mức theo diện tích (Lít/ha)" disabled={!isCreateMode && !canChangeQuota} type="number" min="0" step="any" value={formData.fuelQuotaRate ?? ''} onChange={event => handleChange('fuelQuotaRate', event.target.value === '' ? undefined : Number(event.target.value))} className="mt-1 h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs" />
              </label>}

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Dung tích thùng dầu (Lít)
                </label>
                <input
                  type="number"
                  min="0"
                  value={formData.fuelTankCapacity ?? ''}
                  onChange={(e) => handleChange('fuelTankCapacity', e.target.value ? parseFloat(e.target.value) : undefined)}
                  placeholder="VD: 340"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono text-slate-900 outline-none focus:border-primary focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Trạng thái hệ thống
                </label>
                <SelectText
                  aria-label="Trạng thái hệ thống"
                  value={formData.status}
                  disabled={isCreateMode || role === 'WORKSHOP_MANAGER' || vehicle?.isLiquidated}
                  onChange={value => handleChange('status', value)}
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800 outline-none focus:border-primary focus:bg-white"
                >
                  {formData.status === 'HOAT_DONG' && <option value="HOAT_DONG" disabled>{vehicleStatusName('HOAT_DONG')}</option>}
                  {(canPause || formData.status === 'TAM_DUNG') && <option value="TAM_DUNG" disabled={!canPause}>{vehicleStatusName('TAM_DUNG')}</option>}
                  <option value="CHO_PHAN_CONG">{vehicleStatusName('CHO_PHAN_CONG')}</option>
                  {Object.entries(fleetProfileTechnicalStatus).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </SelectText>
                {!isCreateMode && formData.status !== initialVehicleStatus.current && <label className="mt-2 block text-xs font-semibold">
                  Lý do đổi trạng thái
                  <input value={statusChangeReason} onChange={event => setStatusChangeReason(event.target.value)} required maxLength={1000}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm" />
                </label>}
                {!isCreateMode && <p className="mt-1 text-xs text-slate-500">{Object.prototype.hasOwnProperty.call(fleetProfileTechnicalStatus, initialVehicleStatus.current)
                    ? 'Khi đã xử lý xong, chọn Đang chờ vận hành, nhập lý do rồi lưu.'
                    : 'Hệ thống hiển thị Đang làm việc theo lịch được giao trong ngày, đến trước 17:00.'}</p>}
              </div>



              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Tổng giờ máy lũy kế
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={formData.totalMachineHours ?? ''}
                  readOnly={!isCreateMode}
                  onChange={(e) => handleChange('totalMachineHours', e.target.value ? parseFloat(e.target.value) : undefined)}
                  placeholder="VD: 1450.5"
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-mono text-slate-900 outline-none focus:border-primary focus:bg-white"
                />
              </div>

              {isCreateMode && <label>Số km ban đầu (ODO)
                <input type="number" step="any" value={formData.odoKm ?? ""} onChange={e => handleChange("odoKm", e.target.value === "" ? undefined : Number(e.target.value))} className="mt-1 w-full border border-slate-200" />
              </label>}
              {!isCreateMode && vehicle && <VehicleMeterControl vehicle={vehicle} onSaved={updated => { setFormData(current => ({ ...current, totalMachineHours: updated.currentEngineHours, odoKm: updated.currentOdoKm })); onSuccess(updated); }} />}
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Liên kết HTTPS của ảnh thiết bị
                </label>
                <input
                  type="text"
                  value={formData.imageUrl}
                  onChange={(e) => handleChange('imageUrl', e.target.value)}
                  placeholder="https://..."
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 outline-none focus:border-primary focus:bg-white"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                  Ghi chú / Hiện trạng
                </label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => handleChange('notes', e.target.value)}
                  placeholder="Ghi chú chi tiết về tình trạng thiết bị, lịch sử điều chuyển..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-900 outline-none focus:border-primary focus:bg-white"
                />
              </div>
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
};
