import { Type } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';

export class WorkUnitDto {
  @IsString() @IsNotEmpty() @MaxLength(100) unit: string;
}
export class RenameWorkUnitDto extends WorkUnitDto {
  @IsString() @IsNotEmpty() @MaxLength(100) targetUnit: string;
}

export class DispatchCatalogDto {
  @IsIn(['DISPATCH_JOB_GROUP', 'DISPATCH_JOB_ITEM']) type: 'DISPATCH_JOB_GROUP' | 'DISPATCH_JOB_ITEM';
  @IsString() @IsNotEmpty() @MaxLength(100) code: string;
  @IsString() @IsNotEmpty() @MaxLength(191) name: string;
  @IsOptional() @IsString() @MaxLength(191) nameEn?: string;
  @IsOptional() @IsString() @MaxLength(191) nameKm?: string;
  @IsOptional() @IsString() parentCode?: string;
  @IsOptional() @IsString() @MaxLength(100) targetUnit?: string;
  @IsOptional() @IsString() @MaxLength(5) restStartTime?: string;
  @IsOptional() @IsString() @MaxLength(5) restEndTime?: string;
  @IsOptional() @IsString() @MaxLength(2000) design?: string;
  @IsOptional() @IsString() @MaxLength(1000) vehicleHint?: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsOptional() @IsIn(['WORK', 'DOWNTIME', 'REPORT']) usage?: 'WORK' | 'DOWNTIME' | 'REPORT';
  @IsOptional() @IsIn(['HOAT_DONG', 'TAM_DUNG']) status?: string;
}

export class ResolveDispatchSuggestionDto {
  @IsOptional() @IsString() catalogItemId?: string;
  @IsOptional() @ValidateNested() @Type(() => DispatchCatalogDto) create?: DispatchCatalogDto;
}
