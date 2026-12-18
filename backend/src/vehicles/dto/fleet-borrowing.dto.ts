import { FleetDocumentLinksDto } from '../../common/utils/document-url';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUrl, MaxLength, Min, ValidateNested } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationDto } from '../../common/dto/pagination.dto';

export class BorrowingAssetDto {
  @ApiProperty({ enum: ['VEHICLE', 'IMPLEMENT'] })
  @IsIn(['VEHICLE', 'IMPLEMENT']) assetType: 'VEHICLE' | 'IMPLEMENT';
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) assetId: number;
}
class BorrowingEvidenceDto extends FleetDocumentLinksDto {
  @IsOptional() @IsArray() @ArrayMaxSize(5) @MaxLength(2048, { each: true })
  @IsUrl({ protocols: ['https'], require_protocol: true }, { each: true }) repeatConditionUrls?: string[];
}
export class BorrowingSelectionDto extends BorrowingEvidenceDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) fromUnitId: number;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) toUnitId: number;
  @ApiProperty({ type: [BorrowingAssetDto] })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => BorrowingAssetDto) assets: BorrowingAssetDto[];
}
export class BorrowingRepeatCheckDto extends BorrowingSelectionDto {
  @IsOptional() @IsDateString({ strict: true }) startAt?: string;
}
export class CreateFleetBorrowingDto extends BorrowingSelectionDto {
  @IsOptional() @IsInt() @Min(1) requestId?: number;
  @ApiProperty() @IsDateString({ strict: true }) startAt: string;
  @ApiProperty() @IsDateString({ strict: true }) endAt: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(2000) purpose: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(2000) reason: string;
}
export const BORROWING_ACTIONS = ['lender_approve', 'cg_approve', 'reject', 'propose_adjustment', 'confirm_adjustment_lender', 'confirm_adjustment_borrower', 'decline_adjustment_lender', 'decline_adjustment_borrower', 'handover', 'receive', 'request_return', 'receive_return', 'complete', 'request_extension', 'approve_extension', 'reject_extension', 'report_discrepancy', 'explain_discrepancy', 'resolve_discrepancy', 'return_documents', 'resubmit_documents', 'return_extension_documents', 'resubmit_extension_documents'] as const;
export type BorrowingAction = typeof BORROWING_ACTIONS[number];
export class BorrowingConditionDto {
  @IsString() @IsNotEmpty() @MaxLength(2000) description: string;
  @IsIn(['HOURS', 'KM']) meterType: 'HOURS' | 'KM';
  @IsNumber() @Min(0) meter: number;
  @IsNumber() @Min(0) fuel: number;
  @IsString() @IsNotEmpty() @MaxLength(2000) accessories: string;
}
export class AdvanceFleetBorrowingDto extends BorrowingEvidenceDto {
  @ApiProperty({ enum: BORROWING_ACTIONS }) @IsIn(BORROWING_ACTIONS) action: BorrowingAction;
  @ApiPropertyOptional({ description: 'Bắt buộc trừ khi đồng ý cho mượn hoặc duyệt hồ sơ.' })
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) expectedVersion: number;
  @IsOptional() @ValidateNested() @Type(() => BorrowingConditionDto) condition?: BorrowingConditionDto;
  @IsOptional() @IsDateString({ strict: true }) extensionEndAt?: string;
  @IsOptional() @ValidateNested() @Type(() => BorrowingAssetDto) replacement?: BorrowingAssetDto;
  @IsOptional() @IsDateString({ strict: true }) adjustedStartAt?: string;
  @IsOptional() @IsDateString({ strict: true }) adjustedEndAt?: string;
  @IsOptional() @IsBoolean() hasDiscrepancy?: boolean;
  @IsOptional() @IsString() @MaxLength(2000) responsibility?: string;
  @IsOptional() @IsString() @MaxLength(2000) resolution?: string;
}
export class FleetBorrowingFilterDto extends PaginationDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) vehicleId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) implementId?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() complexCode?: string;
  @ApiPropertyOptional({ enum: ['BORROWED', 'LENT'] }) @IsOptional() @IsIn(['BORROWED', 'LENT']) direction?: 'BORROWED' | 'LENT';
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() stage?: string;
}
