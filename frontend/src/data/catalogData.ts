export interface CompanyEntity {
  id: number;
  code: string;
  name: string;
  address: string;
  field: string;
  businessLicense: string;
  charterCapital: string;
  createdAt: string;
}

export interface CatalogItem {
  displayCode?: string;
  // Old organization IDs remain usable after an audited merge.
  equipmentCount?: number;
  metadataJson?: { organizationVisibility?: 'MECHANICAL_ONLY' | 'SHARED'; organizationSourceCodes?: string[]; organizationMergedIds?: string[]; organizationPreviousNames?: string[]; organizationParentId?: string; companyId?: number | null; cultivatedAreaHa?: number | null; plannedAreaHa?: number | null; defaultFuelQuotaRate?: number | null; defaultFuelQuotaUnit?: 'L_PER_HOUR' | 'L_PER_KM' | 'L_PER_HA' | null; vehicleRegionCode?: string; retiredBy?: string; assetGroup?: string; assetGroups?: string[]; validityMonths?: number | null; reminderDays?: number | null; issuingAgency?: string; referenceDocument?: string; displayCode?: string; displayName?: string; functionalGroup?: string; compatibleVehicles?: string; defaultMaintenanceHours?: number };
  id: string;
  code: string;
  name: string;
  parentCode?: string;
  parentName?: string;
  enterpriseName?: string;
  farmName?: string;
  plotStatus?: string;
  routeFlowType?: 'ONE_WAY' | 'TWO_WAY';
  returnOrigin?: string;
  returnDestination?: string;
  returnCargoName?: string;
  returnTonnage?: number;
  type:
    | 'COMPLEX'
    | 'REGION'
    | 'DEPARTMENT'
    | 'ENTERPRISE'
    | 'FARM'
    | 'TEAM'
    | 'PLOT'
    | 'LAND_PARCEL'
    | 'POSITION'
    | 'JOB_TYPE'
    | 'VEHICLE_CATEGORY'
    | string;
  systemId?: string;
  address?: string;
  managerName?: string;
  phone?: string;
  areaHa?: number;
  status: 'HOAT_DONG' | 'TAM_DUNG';
  description?: string;
  createdAt?: string;
  createdDate?: string;
  createdUser?: string;
  updatedDate?: string;
  updatedUser?: string;
  confirmedDate?: string;
  confirmedUser?: string;
  deletedDate?: string;
  deletedUser?: string;
}
