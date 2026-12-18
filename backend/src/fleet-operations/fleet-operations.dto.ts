import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, ValidateNested } from 'class-validator';

export class OperationFilterDto {
  @IsOptional() @IsIn(['1']) includeAllAssets?: '1';
  @IsOptional() @IsString() @MaxLength(50) complexCode?: string;
  @IsOptional() @IsString() @MaxLength(50) regionCode?: string;
  @IsOptional() @IsInt() @Type(() => Number) @Min(1) vehicleTypeId?: number;
  @IsOptional() @IsString() @MaxLength(191) jobId?: string;
  @IsOptional() @IsString() @MaxLength(100) assetGroup?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @Matches(/^(VEHICLE|IMPLEMENT):[1-9]\d{0,9}$/) assetKey?: string;
}
export class WorkPlanFilterDto extends OperationFilterDto {
  @IsOptional() @IsIn(['1']) includeUnfinished?: '1';
  @IsOptional() @IsString() @MaxLength(191) planCode?: string;
  @IsOptional() @IsString() @MaxLength(191) planTitle?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) executionUnitId?: number;
}

export class OperationalReportFilterDto extends OperationFilterDto {
  @IsOptional() @Matches(/^BC(?:0[1-9]|10)$/) reportCode?: import('./operational-report-codes').ReportCode;
  @IsOptional() @IsIn(['WORKPLACE']) reportContext?: 'WORKPLACE';
}

export class VehicleMonthFilterDto extends OperationFilterDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month!: string;
}

export class FleetSourceFilterDto extends OperationFilterDto {
  @IsOptional() @IsInt() @Type(() => Number) @Min(1) requestId?: number;
}

export class StandardDto {
  @IsUUID() clientRequestId: string;
  @IsString() @MaxLength(50) complexCode: string;
  @IsInt() @Min(1) vehicleTypeId: number;
  @IsString() @MaxLength(191) jobId: string;
  @IsString() @MaxLength(50) outputUnit: string;
  @IsIn(['HOURS', 'KM', 'OUTPUT']) fuelBasis: string;
  @IsNumber() @Min(0) fuelRate: number;
  @IsOptional() @IsNumber() @Min(0) fuelTolerancePercent?: number | null;
  @IsNumber() @Min(0) productivityRate: number;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom: string;
  @IsString() @MaxLength(191) documentNumber: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) documentDate: string;
  @IsString() @MaxLength(191) documentSigner: string;
  @IsOptional() @IsBoolean() submit?: boolean;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}
export class OperationTransitionDto {
  @IsInt() @Min(1) expectedVersion: number;
  @IsIn(['submit', 'approve', 'reject', 'confirm', 'request', 'reconcile', 'accept', 'revoke']) action: string;
  @IsOptional() @IsString() @MaxLength(2000) reason?: string;
  @IsOptional() @IsNumber() @Min(0) quantity?: number;
}
export class ReportWindowDto {
  @IsInt() @Min(1) managementUnitId: number;
  @Matches(/^(VEHICLE|IMPLEMENT):[1-9]\d{0,9}$/) assetKey: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) reportDate: string;
  @IsString() @MaxLength(40) expiresAt: string;
  @IsString() @MaxLength(2000) reason: string;
}
export class MeterChangeDto {
  @IsUUID() clientRequestId: string;
  @IsInt() @Min(1) managementUnitId: number;
  @Matches(/^(VEHICLE|IMPLEMENT):[1-9]\d{0,9}$/) assetKey: string;
  @IsIn(['HOURS', 'KM']) meterType: string;
  @IsNumber() @Min(0) oldReading: number;
  @IsNumber() @Min(0) newReading: number;
  @IsString() @MaxLength(40) effectiveAt: string;
  @IsString() @MaxLength(2000) reason: string;
}
export class DayReportDto {
  @IsOptional() @IsString() @MaxLength(2000) lateEntryReason?: string;
  @IsOptional() @IsNumber() @Min(0) receivedFuel?: number | null;
  @IsUUID() clientRequestId: string;
  @IsInt() @Min(1) managementUnitId: number;
  @Matches(/^(VEHICLE|IMPLEMENT):[1-9]\d{0,9}$/) assetKey: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) reportDate: string;
  @IsIn(['READY_IDLE', 'BROKEN_WAITING', 'IN_WORKSHOP']) activity: string;
  @IsString() @MaxLength(2000) reason: string;
  @IsOptional() @IsBoolean() submit?: boolean;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}
export class PlanItemDto {
  @IsOptional() @IsBoolean() proposeWorkLocation?: boolean;
  @IsOptional() @IsString() @MaxLength(191) workLocationId?: string;
  @IsUUID() key: string;
  @IsString() @MaxLength(191) title: string;
  @IsString() @MaxLength(191) jobId: string;
  @IsString() @MaxLength(1000) workLocation: string;
  @IsNumber() @Min(0) targetQuantity: number;
  @IsString() @MaxLength(50) outputUnit: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) expectedEndDate?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}
export class ReturnPlanDto {
  @IsInt() @Min(1) expectedVersion: number;
  @IsString() @MaxLength(2000) reason: string;
}
export class ReviewPlanDto {
  @IsInt() @Min(1) expectedVersion: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PlanItemDto) items: PlanItemDto[];
  @IsOptional() @IsString() @MaxLength(2000) reason?: string;
}
export class BulkDailyTransitionDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) reportDate: string;
  @IsInt() @Min(1) managementUnitId: number;
  @IsIn(['confirm', 'reject']) action: 'confirm' | 'reject';
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => DailyVersionDto) rows: DailyVersionDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => DailyVersionDto) activityRows?: DailyVersionDto[];
  @IsOptional() @IsString() @MaxLength(2000) reason?: string;
}
export class DailyVersionDto {
  @IsInt() @Min(1) id: number;
  @IsInt() @Min(1) version: number;
}
