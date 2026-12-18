import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';

export const organizationTypes = ['COMPLEX', 'REGION', 'ENTERPRISE', 'FARM', 'PLOT', 'LAND_PARCEL'] as const;
export type OrganizationType = typeof organizationTypes[number];
export class OrganizationRowDto {
  @IsIn(organizationTypes) type: OrganizationType;
  @IsString() @MaxLength(191) code: string;
  @IsString() @MaxLength(191) name: string;
  @IsOptional() @IsString() @MaxLength(191) targetId?: string;
  @IsOptional() @IsString() @MaxLength(191) parentId?: string;
  @IsOptional() @IsString() @MaxLength(191) parentCode?: string;
  @IsOptional() @IsString() @MaxLength(191) enterpriseCode?: string;
  @IsOptional() @IsString() @MaxLength(191) farmCode?: string;
  @IsOptional() @IsString() @MaxLength(191) vehicleRegionCode?: string;
  @IsOptional() @IsString() @MaxLength(191) address?: string;
  @IsOptional() @IsString() @MaxLength(191) managerName?: string;
  @IsOptional() @IsString() @MaxLength(191) phone?: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(191) plotStatus?: string;
  @IsOptional() @IsIn(['HOAT_DONG', 'TAM_DUNG']) status?: string;
  @IsOptional() @IsNumber() @Min(0) cultivatedAreaHa?: number;
  @IsOptional() @IsNumber() @Min(0) plannedAreaHa?: number;
  @IsOptional() @IsNumber() @Min(0) areaHa?: number;
  @IsString() @MaxLength(255) source: string;
  @IsInt() @Min(1) sourceRow: number;
}
export class OrganizationMappingDto {
  @IsIn(organizationTypes) type: OrganizationType;
  @IsString() @MaxLength(191) sourceCode: string;
  @IsString() @MaxLength(191) targetId: string;
}
export class OrganizationImportDto {
  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => OrganizationRowDto)
  rows: OrganizationRowDto[];
  @IsArray() @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => OrganizationMappingDto)
  mappings: OrganizationMappingDto[];
  @IsOptional() @IsString() @MaxLength(64) previewHash?: string;
}
