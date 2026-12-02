import { IsOptional, IsString, MaxLength } from 'class-validator';

export const FLEET_ATTRIBUTE_KEYS: Record<string, string> = {
  CONTRACT_STATUS: 'contractStatus',
  ASSET_WORK: 'work', ASSET_OWNERSHIP: 'ownership', METER_STATUS: 'meterStatus', FUEL_TYPE: 'fuelType',
};

/** Các cột dùng chung của sheet DM MMTB TỔNG; không chứa mã/serial tài sản. */
export class FleetCatalogAttributesDto {
  @IsOptional() @IsString() @MaxLength(191) productivity?: string;
  @IsOptional() @IsString() @MaxLength(32) fuelQuotaHour?: string;
  @IsOptional() @IsString() @MaxLength(32) fuelQuotaKm?: string;
  @IsOptional() @IsString() @MaxLength(191) contractStatus?: string;
  @IsOptional() @IsString() @MaxLength(191) work?: string;
  @IsOptional() @IsString() @MaxLength(191) ownership?: string;
  @IsOptional() @IsString() @MaxLength(191) meterStatus?: string;
  @IsOptional() @IsString() @MaxLength(191) fuelType?: string;
  @IsOptional() @IsString() @MaxLength(4) firstUseYear?: string;
  @IsOptional() @IsString() @MaxLength(4) receivedYear?: string;
  @IsOptional() @IsString() @MaxLength(4) usedYearsAtReception?: string;
}
