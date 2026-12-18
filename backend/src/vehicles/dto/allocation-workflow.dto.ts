import { FleetDocumentLinksDto } from '../../common/utils/document-url';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { BorrowingAssetDto } from './fleet-borrowing.dto';

export class ProposeAllocationDto extends FleetDocumentLinksDto {
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(191, { each: true }) purposeJobIds?: string[];
  @IsOptional() @IsIn(['INITIAL_ALLOCATION', 'TRANSFER', 'RECALL']) kind?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => BorrowingAssetDto) assets: BorrowingAssetDto[];
  @IsOptional() @IsInt() @Min(1) toUnitId?: number;
  @IsOptional() @IsInt() @Min(1) requestId?: number;
  @IsDateString() requestedDate: string;
  @IsString() @IsNotEmpty() @MaxLength(2000) reason: string;
  @IsString() @IsNotEmpty() @MaxLength(2000) purpose: string;
  @IsOptional() @IsString() @MaxLength(191) destination?: string;
  @IsOptional() @IsInt() @Min(1) destinationDepotId?: number;
}
export class SignedAllocationDto extends ProposeAllocationDto {
  @IsIn(['INITIAL_ALLOCATION', 'TRANSFER']) kind: string;
  @IsString() @IsNotEmpty() @MaxLength(191) handoverRef: string;
}

export class AllocationBaselineDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => BorrowingAssetDto) assets: BorrowingAssetDto[];
}

export class DirectRecallDto extends AllocationBaselineDto {
  @IsInt() @Min(1) fromUnitId: number;
  @IsInt() @Min(1) destinationDepotId: number;
  @IsOptional() @IsString() @MaxLength(2000) reason?: string;
}

export class AllocationActionDto extends FleetDocumentLinksDto {
  @IsIn(['review', 'return', 'decision', 'prepare_handover', 'handover', 'receive', 'discrepancy', 'resolve', 'complete_signed']) action: string;
  @IsInt() @Min(0) expectedVersion: number;
  @IsString() @IsNotEmpty() @MaxLength(2000) note: string;
  @IsOptional() @IsIn(['AGREED', 'ADJUSTED', 'REJECTED', 'DIRECT']) decision?: string;
  @IsOptional() @IsString() @MaxLength(191) decisionBy?: string;
  @IsOptional() @IsDateString() decisionDate?: string;
  @IsOptional() @IsString() @MaxLength(2000) decisionRef?: string;
  @IsOptional() @IsInt() @Min(1) toUnitId?: number;
  @IsOptional() @IsString() @MaxLength(2000) decidedPurpose?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(191, { each: true }) decidedJobIds?: string[];
  @IsOptional() @IsDateString() handoverDate?: string;
  @IsOptional() @IsString() @MaxLength(191) handoverRef?: string;
  @IsOptional() @IsString() @MaxLength(191) handoverPerson?: string;
  @IsOptional() @IsString() @MaxLength(191) receiverPerson?: string;
  @IsOptional() @IsString() @MaxLength(2000) condition?: string;
  @IsOptional() @IsIn(['HOURS', 'KM']) meterType?: string;
  @IsOptional() @Min(0) @Type(() => Number) meter?: number;
  @IsOptional() @Min(0) @Type(() => Number) fuel?: number;
  @IsOptional() @IsString() @MaxLength(2000) accessories?: string;
}
export class CreateVehicleRequestDto extends FleetDocumentLinksDto {
  @IsInt() @Min(1) managementUnitId: number;
  @IsInt() @Min(1) vehicleTypeId: number;
  @IsInt() @Min(1) @Max(100) quantity: number;
  @IsDateString() startAt: string;
  @IsDateString() endAt: string;
  @IsString() @IsNotEmpty() @MaxLength(2000) purpose: string;
  @IsString() @IsNotEmpty() @MaxLength(2000) reason: string;
}
export class PlanVehicleRequestDto {
  @IsIn(['mark_seen', 'consider', 'propose', 'decide', 'reopen']) action: string;
  @IsOptional() @IsIn(['INITIAL_ALLOCATION', 'TRANSFER', 'BORROWING', 'UNMET']) plan?: string;
  @IsString() @IsNotEmpty() @MaxLength(2000) note: string;
  @IsString() @IsNotEmpty() expectedUpdatedAt: string;
}
