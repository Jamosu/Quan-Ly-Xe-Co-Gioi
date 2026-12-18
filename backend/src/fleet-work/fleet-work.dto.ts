import { Type, Transform } from 'class-transformer';
import { OmitType } from '@nestjs/swagger';
import { WorkLocationInputDto } from '../operational-locations/work-location.dto';
import { planAssignmentRowLimit } from '../common/utils/work-plan-excel-columns';
import { WorkRecordFilterDto } from '../common/dto/work-record-filter.dto';
import { Equals, IsIn, ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class DriverWorkDayDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) date: string;
}
export class AcknowledgeFleetWorkDto extends DriverWorkDayDto {
  @IsInt() @Min(1) expectedVersion: number;
}
export class AcknowledgeFleetWorkOnBehalfDto extends AcknowledgeFleetWorkDto {
  @Transform(({ obj, key }) => obj[key])
  @Equals(true, { message: 'Xác nhận đã gọi điện và tài xế đồng ý nhận việc.' }) phoneConfirmed: boolean;
}

export class FleetWorkFilterDto extends WorkRecordFilterDto {
  @IsOptional() @IsIn(['1']) includeUnfinished?: '1';
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection?: 'asc' | 'desc' = 'asc';
  @IsOptional() @IsIn(['1']) availableOnly?: '1';
  @IsOptional() @IsIn(['1']) includeStatusCounts?: '1';
  @IsOptional() @IsIn(['ASSIGNED', 'LATE_RECEIPT', 'IN_PROGRESS', 'COMPLETED']) status?: 'ASSIGNED' | 'LATE_RECEIPT' | 'IN_PROGRESS' | 'COMPLETED';
  @IsOptional() @IsString() @MaxLength(191) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) excludeAssignmentId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @IsDateString() startAt: string;
  @IsDateString() endAt: string;
  @Type(() => Number) @IsInt() @Min(1) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 30;
}
export const planAssignmentClockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export class PlanAssignmentRowDto extends DriverWorkDayDto {
  @IsOptional() @IsString() @MaxLength(1000) workLocation?: string;
  @IsOptional() @IsString() @MaxLength(191) workLocationId?: string;
  @IsOptional() @IsBoolean() proposeWorkLocation?: boolean;
  @IsInt() @Min(2) @Max(1048576) line: number;
  @IsOptional() @Matches(/^\d{9,17}$/) planCode?: string;
  @Matches(/^\d{9,16}$/) batchCode: string;
  @Matches(planAssignmentClockPattern) startTime: string;
  @Matches(planAssignmentClockPattern) endTime: string;
  @IsString() @MinLength(1) @MaxLength(600) vehicleCode: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(191) driverCode?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(191) leaderCode?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(600) driverName?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(600) leaderName?: string;
  @IsOptional() @IsString() @MaxLength(600) supplementalCode?: string;
  @IsOptional() @IsNumber() @Min(0) quantity?: number | null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class PlanAssignmentImportDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(planAssignmentRowLimit) @ValidateNested({ each: true }) @Type(() => PlanAssignmentRowDto)
  rows: PlanAssignmentRowDto[];
}
class PlanAssignmentPreviewRowDto extends OmitType(PlanAssignmentRowDto, ['startTime', 'endTime', 'vehicleCode'] as const) {
  @IsString() @MaxLength(5) startTime: string;
  @IsString() @MaxLength(5) endTime: string;
  @IsString() @MaxLength(600) vehicleCode: string;
}
export class PlanAssignmentPreviewDto {
  @IsArray() @ArrayMaxSize(planAssignmentRowLimit) @ValidateNested({ each: true }) @Type(() => PlanAssignmentPreviewRowDto)
  rows: PlanAssignmentPreviewRowDto[];
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10000) @ArrayUnique() @Matches(/^\d{9,16}$/, { each: true })
  referenceBatchCodes?: string[];
}
export class AssignmentExcelExportDto {
  @IsArray() @ArrayMinSize(1) @ArrayUnique()
  @IsInt({ each: true }) @Min(1, { each: true }) batchIds: number[];
}

export class OutsideWorkTemplateDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(2147483647) managementUnitId?: number;
}

export class OutsideWorkExcelRowDto {
  @IsInt() @Min(2) @Max(1048576) line: number;
  @IsString() @MaxLength(10) date: string;
  @IsString() @MaxLength(5) startTime: string;
  @IsString() @MaxLength(5) endTime: string;
  @IsString() @MaxLength(1000) unit: string;
  @IsString() @MaxLength(1000) jobName: string;
  @IsString() @MaxLength(1000) jobCode: string;
  @IsString() @MaxLength(1000) workLocation: string;
  @IsOptional() @IsBoolean() proposeWorkLocation?: boolean;
  @IsString() @MaxLength(1000) vehicleCode: string;
  @IsString() @MaxLength(1000) supplementalCode: string;
  @IsString() @MaxLength(1000) driverName: string;
  @IsString() @MaxLength(1000) leaderName: string;
  @IsString() @MaxLength(1000) outputUnit: string;
  @IsString() @MaxLength(1000) quantity: string;
  @IsString() @MaxLength(2000) notes: string;
}

export class OutsideWorkExcelDto extends OutsideWorkTemplateDto {
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => OutsideWorkExcelRowDto)
  rows: OutsideWorkExcelRowDto[];
}

export class SaveFleetWorkDto extends WorkLocationInputDto {
  @IsOptional() @IsInt() @Min(1) continuationOfId?: number;
  @IsOptional() @IsInt() @Min(1) continuationVersion?: number;
  @IsOptional() @IsInt() @Min(1) batchId?: number | null;
  @IsUUID() clientRequestId: string;
  @IsInt() @Min(1) managementUnitId: number;
  @IsInt() @Min(1) driverEmployeeId: number;
  @IsOptional() @IsInt() @Min(1) teamLeaderEmployeeId?: number;
  @IsOptional() @IsInt() @Min(1) vehicleId?: number | null;
  @IsOptional() @IsInt() @Min(1) implementId?: number | null;
  @IsOptional() @IsString() @MaxLength(24) @Matches(/^(VEHICLE|IMPLEMENT):[1-9]\d*$/) supplementalAssetKey?: string | null;
  @IsString() @MinLength(1) @MaxLength(191) jobId: string;
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value) @IsString() @MinLength(1) @MaxLength(191) title: string;
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value) @IsString() @MinLength(1) @MaxLength(1000) workLocation: string;
  @IsDateString() startAt: string;
  @IsDateString() endAt: string;
  @IsOptional() @IsNumber() @Min(0) plannedQuantity?: number | null;
  @IsOptional() @IsString() @MaxLength(50) outputUnit?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}

export class SaveFleetWorkDayDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(planAssignmentRowLimit) @ValidateNested({ each: true }) @Type(() => SaveFleetWorkDto) items: SaveFleetWorkDto[];
}
export class SaveFleetWorkBatchDto extends WorkLocationInputDto {
  @IsUUID() clientRequestId: string;
  @IsInt() @Min(1) managementUnitId: number;
  @IsString() @MinLength(1) @MaxLength(191) title: string;
  @IsOptional() @IsString() @MaxLength(500) planReference?: string;
  @IsString() @MinLength(1) @MaxLength(191) jobId: string;
  @IsString() @MinLength(1) @MaxLength(1000) workLocation: string;
  @IsNumber() @Min(0) targetQuantity: number;
  @IsString() @MinLength(1) @MaxLength(50) outputUnit: string;
  @IsDateString() startDate: string;
  @IsOptional() @IsDateString() expectedEndDate?: string;
}
export class FleetWorkBatchFilterDto {
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) fromDate?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) toDate?: string;
  @IsOptional() @IsIn(['1']) includeUnfinished?: '1';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) planId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
}
export class CloseFleetWorkBatchDto {
  @IsOptional() @IsDateString() endDate?: string;
  @IsInt() @Min(1) expectedVersion: number;
  @IsBoolean() closed: boolean;
  @IsString() @MinLength(1) @MaxLength(2000) reason: string;
}
export class RescheduleFleetWorkRowDto {
  @IsInt() @Min(1) id: number;
  @IsInt() @Min(1) expectedVersion: number;
  @IsUUID() clientRequestId: string;
  @IsDateString() startAt: string;
  @IsDateString() endAt: string;
  @IsOptional() @IsDateString() continueFromAt?: string;
  @IsOptional() @IsNumber() @Min(0) remainingQuantity?: number;
}
export class RescheduleFleetWorkDto {
  @IsString() @MinLength(1) @MaxLength(2000) reason: string;
  @IsBoolean() preview: boolean;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => RescheduleFleetWorkRowDto) items: RescheduleFleetWorkRowDto[];
}
