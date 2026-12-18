import { FuelQuotaUnit, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface FuelQuotaVehicle {
  code: string;
  complexCode?: string;
  fuelQuotaRate?: number | null;
  fuelQuotaUnit?: FuelQuotaUnit;
  importMetadata?: Prisma.JsonValue;
}

export const mmtbCodeOf = (code: string) => code.normalize('NFC').trim().toUpperCase().replace(/-\d+$/, '');

export function fuelQuotaBaseline(vehicle: FuelQuotaVehicle) {
  const metadata = vehicle.importMetadata as Prisma.JsonObject | undefined;
  const baseline = metadata?.fuelQuotaBaseline as Prisma.JsonObject | undefined;
  if (vehicle.complexCode !== 'KOUN_MOM' || !baseline || baseline.code !== vehicle.code
    || typeof baseline.rate !== 'number' || !Number.isFinite(baseline.rate) || baseline.rate < 0
    || !Object.values(FuelQuotaUnit).includes(baseline.unit as FuelQuotaUnit)) return null;
  return { code: String(baseline.code), rate: baseline.rate, unit: baseline.unit as FuelQuotaUnit,
    source: String(baseline.source), sheet: String(baseline.sheet), row: Number(baseline.row) };
}

type FuelCatalog = { code: string; metadataJson: Prisma.JsonValue };

export function resolveVehicleFuelQuota<T extends FuelQuotaVehicle>(vehicle: T, catalogs: FuelCatalog[] | ReadonlyMap<string, FuelCatalog> = []) {
  const mmtbCode = mmtbCodeOf(vehicle.code);
  const baseline = fuelQuotaBaseline(vehicle);
  const catalog = Array.isArray(catalogs) ? catalogs.find(item => item.code === mmtbCode) : catalogs.get(mmtbCode);
  const defaults = catalog?.metadataJson as Prisma.JsonObject | undefined;
  const hasDefault = typeof defaults?.defaultFuelQuotaRate === 'number' && Number.isFinite(defaults.defaultFuelQuotaRate)
    && defaults.defaultFuelQuotaRate >= 0 && Object.values(FuelQuotaUnit).includes(defaults.defaultFuelQuotaUnit as FuelQuotaUnit);
  const own = vehicle.fuelQuotaRate != null;
  return { ...vehicle, mmtbCode, fuelQuotaBaseline: baseline,
    effectiveFuelQuotaRate: own ? vehicle.fuelQuotaRate : baseline?.rate ?? (hasDefault ? defaults.defaultFuelQuotaRate as number : null),
    effectiveFuelQuotaUnit: own ? vehicle.fuelQuotaUnit : baseline?.unit ?? (hasDefault ? defaults.defaultFuelQuotaUnit as FuelQuotaUnit : null),
    fuelQuotaSource: own ? 'VEHICLE' : baseline ? 'EXCEL' : hasDefault ? 'MMTB_CODE' : null,
  };
}

export async function withVehicleFuelQuotas<T extends FuelQuotaVehicle>(db: PrismaService | Prisma.TransactionClient, vehicles: T[]) {
  const codes = [...new Set(vehicles.filter(vehicle => vehicle.fuelQuotaRate === null && !fuelQuotaBaseline(vehicle)).map(vehicle => mmtbCodeOf(vehicle.code)))];
  const catalogs = codes.length ? await db.catalogItem.findMany({
    where: { type: 'MMTB_CODE', code: { in: codes }, status: 'HOAT_DONG', deletedUser: null },
    select: { code: true, metadataJson: true },
  }) : [];
  const byCode = new Map<string, FuelCatalog>();
  for (const item of catalogs) if (!byCode.has(item.code)) byCode.set(item.code, item);
  return vehicles.map(vehicle => resolveVehicleFuelQuota(vehicle, byCode));
}
