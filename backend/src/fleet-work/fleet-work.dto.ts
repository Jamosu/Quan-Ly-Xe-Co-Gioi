import { Type, Transform } from 'class-transformer';
import { IsIn, ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class FleetWorkFilterDto {
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection?: 'asc' | 'desc' = 'asc';
  @IsOptional() @IsIn(['1']) availableOnly?: '1';
  @IsOptional() @IsIn(['1']) includeStatusCounts?: '1';
  @IsOptional() @IsIn(['ASSIGNED', 'COMPLETED']) status?: 'ASSIGNED' | 'COMPLETED';
  @IsOptional() @IsString() @MaxLength(191) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) excludeAssignmentId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @IsDateString() startAt: string;
  @IsDateString() endAt: string;
  @Type(() => Number) @IsInt() @Min(1) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 30;
}
export class SaveFleetWorkDto {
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
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => SaveFleetWorkDto) items: SaveFleetWorkDto[];
}
export class SaveFleetWorkBatchDto {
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
