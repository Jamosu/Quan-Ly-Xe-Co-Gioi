import { Type } from 'class-transformer';
import { PickType } from '@nestjs/swagger';
import { SaveFleetWorkDto } from '../fleet-work/fleet-work.dto';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDefined, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, IsNumber, ValidateIf, ValidateNested } from 'class-validator';

export class DailyReportFilterDto {
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection?: 'asc' | 'desc' = 'asc';
  @IsOptional() @IsIn(['1']) includeActivity?: '1';
  @IsOptional() @Matches(/^(VEHICLE|IMPLEMENT):[1-9]\d{0,9}$/) assetKey?: string;
  @IsOptional() @IsIn(['1']) linkedOnly?: '1';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) assignmentId?: number;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}$/) month?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) toDate?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @IsOptional() @IsIn(['DRAFT', 'SUBMITTED_ON_TIME', 'ACCEPTED', 'REVISION_REQUESTED']) status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit = 30;
}

export class SaveDailyReportDto {
  @IsOptional() @IsString() @MaxLength(100) workFenceId?: string | null;
  @IsOptional() @IsIn(['WORKING', 'READY_IDLE', 'BROKEN_WAITING', 'IN_WORKSHOP']) activity?: string;
  @IsOptional() @IsString() @MaxLength(2000) activityReason?: string;
  @IsOptional() @IsString() @MaxLength(2000) lateEntryReason?: string;
  @IsOptional() @IsInt() @Min(1) meterChangeId?: number | null;
  @IsOptional() @IsInt() @Min(1) assignmentId?: number;
  @IsOptional() @IsString() @MaxLength(2000) revisionReason?: string;
  @IsOptional() @IsInt() @Min(1) assignmentVersion?: number;
  @IsOptional() @IsBoolean() submit?: boolean;
  @IsUUID() clientRequestId: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) reportDate: string;
  @IsInt() @Min(1) managementUnitId: number;
  @IsOptional() @IsInt() @Min(1) vehicleId?: number;
  @IsOptional() @IsInt() @Min(1) implementId?: number;
  @IsOptional() @Matches(/^(VEHICLE|IMPLEMENT):[1-9]\d{0,9}$/) supplementalAssetKey?: string | null;
  @ValidateIf(row => !row.activity || row.activity === 'WORKING') @IsString() @MaxLength(191) jobId: string;
  @ValidateIf(row => !row.activity || row.activity === 'WORKING') @IsIn(['HOURS', 'KM']) meterType: 'HOURS' | 'KM';
  @ValidateIf(row => !row.activity || row.activity === 'WORKING') @IsString() @MaxLength(191) operatorName: string;
  @IsOptional() @IsInt() @Min(1) teamLeaderEmployeeId?: number | null;
  @ValidateIf(row => !row.activity || row.activity === 'WORKING') @IsString() @MaxLength(1000) workLocation: string;
  @IsOptional() @IsNumber() @Min(0) meterStart?: number | null;
  @IsOptional() @IsNumber() @Min(0) meterEnd?: number | null;
  @IsOptional() @IsNumber() @Min(0) actualOutput?: number | null;
  @IsOptional() @IsString() @MaxLength(191) outputUnit?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(24) actualHours?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(24) idleHours?: number | null;
  @IsOptional() @IsNumber() @Min(0) fuelRate?: number | null;
  @IsOptional() @IsNumber() @Min(0) receivedFuel?: number | null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}

export class DailyReportTransitionDto {
  @IsOptional() @IsBoolean() incorrectAsset?: boolean;
  @IsInt() @Min(1) expectedVersion: number;
  @IsOptional() @IsString() @MaxLength(2000) reason?: string;
}

export class CorrectDailyReportDto extends DailyReportTransitionDto {
  @IsOptional() @IsNumber() @Min(0) meterStart?: number;
  @IsOptional() @IsNumber() @Min(0) meterEnd?: number;
  @IsOptional() @IsNumber() @Min(0) actualOutput?: number;
  @IsOptional() @IsNumber() @Min(0) receivedFuel?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(24) actualHours?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(24) idleHours?: number;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class SaveDailyReportBatchDto {
  @Matches(/^\d{4}-\d{2}$/) month: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => SaveDailyReportDto)
  rows: SaveDailyReportDto[];
}

class UnplannedDiaryValuesDto extends PickType(SaveDailyReportDto, [
  'meterType', 'meterStart', 'meterEnd', 'meterChangeId', 'actualOutput', 'receivedFuel', 'actualHours', 'idleHours', 'fuelRate', 'workFenceId', 'lateEntryReason', 'notes', 'submit',
] as const) {}

export class CreateUnplannedDiaryDto {
  @IsDefined() @ValidateNested() @Type(() => SaveFleetWorkDto) work: SaveFleetWorkDto;
  @IsDefined() @ValidateNested() @Type(() => UnplannedDiaryValuesDto) report: UnplannedDiaryValuesDto;
}

export class CreateUnplannedDiaryBatchDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => CreateUnplannedDiaryDto)
  items: CreateUnplannedDiaryDto[];
}

export class RemindDiaryDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) date: string;
  @IsUUID() clientRequestId: string;
}
