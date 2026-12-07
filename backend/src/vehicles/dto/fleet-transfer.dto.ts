import { complexCodePattern } from '../../common/utils/active-complex';
import { FleetDocumentLinksDto } from '../../common/utils/document-url';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { OmitType } from '@nestjs/swagger';
import { BorrowingAssetDto } from './fleet-borrowing.dto';
import { PaginationDto } from '../../common/dto/pagination.dto';


export class CreateFleetTransferDto extends FleetDocumentLinksDto {
  @IsIn(['VEHICLE', 'IMPLEMENT']) assetType: 'VEHICLE' | 'IMPLEMENT';
  @Type(() => Number) @IsInt() @Min(1) assetId: number;
  @Type(() => Number) @IsInt() @Min(1) toUnitId: number;
  @IsDateString() requestedDate: string;
  @IsString() @IsNotEmpty() @MaxLength(2000) reason: string;
  @IsOptional() @IsString() @MaxLength(191) handoverPerson?: string;
  @IsString() @IsNotEmpty() @MaxLength(191) receiverPerson: string;
  @IsOptional() @IsString() @MaxLength(191) destination?: string;
  @IsOptional() @IsString() @MaxLength(191) managerName?: string;
  @IsOptional() @IsString() @MaxLength(191) managerPhone?: string;
  @IsOptional() @IsString() @MaxLength(2000) documentRef?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class AdvanceFleetTransferDto {
  @IsIn(['validate', 'return', 'handover', 'receive']) action: 'validate' | 'return' | 'handover' | 'receive';
  @IsString() @IsNotEmpty() @MaxLength(2000) note: string;
  @IsOptional() @IsString() @MaxLength(2000) documentRef?: string;
}

export class CreateFleetTransferBatchDto extends OmitType(CreateFleetTransferDto, ['assetId', 'assetType'] as const) {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => BorrowingAssetDto)
  assets: BorrowingAssetDto[];
}

export class AddFleetDocumentDto extends FleetDocumentLinksDto {
  @IsString() @IsNotEmpty() @MaxLength(2000) note: string;
}

export class FleetTransferFilterDto extends PaginationDto {
  @IsOptional() @Matches(complexCodePattern) complexCode?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) vehicleId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) implementId?: number;
}

export class CorrectFleetHandoverDateDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) handoverDate: string;
  @IsString() @IsNotEmpty() @MaxLength(2000) note: string;
}
