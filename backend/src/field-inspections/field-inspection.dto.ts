import { ArrayUnique, IsArray, Matches, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { FleetDocumentLinksDto } from '../common/utils/document-url';

export class FieldInspectionDto extends FleetDocumentLinksDto {
  @IsOptional() @IsInt() @Min(1) alertEventId?: number;
  @IsOptional() @IsBoolean() requiresExplanation?: boolean;
  @IsIn(['VEHICLE', 'IMPLEMENT']) assetType: 'VEHICLE' | 'IMPLEMENT';
  @IsInt() @Min(1) assetId: number;
  @IsOptional() @IsArray() @ArrayUnique() @Matches(/^(VEHICLE|IMPLEMENT):[1-9]\d{0,9}$/, { each: true }) additionalAssetKeys?: string[];
  @IsDateString() inspectedAt: string;
  @IsOptional() @IsString() @MaxLength(191) location?: string;
  @IsOptional() @IsString() @MaxLength(191) inspector?: string;
  @IsIn(['VAN_HANH', 'BDC1', 'KHAC']) classification: string;
  @IsString() @MaxLength(4000) description: string;
  @IsOptional() @IsIn(['MATCH', 'VIOLATION', 'DATA_ERROR']) conclusion?: string;
  @IsOptional() @IsString() @MaxLength(2000) correctiveAction?: string;
  @IsOptional() @IsDateString() dueAt?: string;
  @IsOptional() @IsString() @MaxLength(191) directResponsible?: string;
  @IsOptional() @IsString() @MaxLength(191) indirectResponsible1?: string;
  @IsOptional() @IsString() @MaxLength(191) indirectResponsible2?: string;
  @IsOptional() @IsString() @MaxLength(191) operationsManager?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsInt() @Min(0) expectedVersion?: number;
}

export class CloseFieldInspectionDto {
  @IsInt() @Min(0) expectedVersion: number;
  @IsString() @MaxLength(2000) note: string;
}

export class ImportFieldInspectionDto {
  @IsOptional() @IsString() @MaxLength(2048) sourceUrl?: string;
  @IsOptional() @IsString() @MaxLength(60) complexCode?: string;
}
