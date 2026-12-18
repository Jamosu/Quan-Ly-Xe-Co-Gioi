import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  FuelQuotaUnit,
  ImplementCategory,
  ImplementRequirement,
  VehicleCategory,
  VehicleOperationalDomain,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsArray,
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsISO8601,
  ValidateNested,
  IsEnum,
  IsInt,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export const KOUN_MOM_SUMMARY_SOURCE = 'KOUN_MOM_01_TH';
export const KOUN_MOM_SUMMARY_PREFIX = 'KM_TH_';
export const LP_DP_REPORT_SOURCE = 'LP_DP_REPORT';

export class CreateVehicleTypeDto {
  @ApiPropertyOptional({ type: [String], description: 'Công việc được phép theo công năng loại xe' })
  @IsOptional() @IsArray() @ArrayMaxSize(1000) @ArrayUnique() @IsString({ each: true }) @IsNotEmpty({ each: true })
  allowedWorkIds?: string[];
  @ApiPropertyOptional({ enum: [KOUN_MOM_SUMMARY_SOURCE] })
  @IsOptional()
  @IsIn([KOUN_MOM_SUMMARY_SOURCE])
  catalogSource?: typeof KOUN_MOM_SUMMARY_SOURCE;

  @ApiProperty({ example: 'MAY_DAO' })
  @IsString()
  @IsNotEmpty()
  code: string;

  @ApiProperty({ example: 'Máy đào' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'MAY_CONG_TRINH' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(191)
  assetGroup?: string;

  @ApiPropertyOptional({ enum: VehicleCategory })
  @IsOptional()
  @IsEnum(VehicleCategory)
  category?: VehicleCategory;

  @ApiPropertyOptional({ enum: ImplementCategory })
  @IsOptional()
  @IsEnum(ImplementCategory)
  implementCategory?: ImplementCategory;

  @ApiPropertyOptional({ enum: VehicleOperationalDomain })
  @IsOptional()
  @IsEnum(VehicleOperationalDomain)
  operationalDomain?: VehicleOperationalDomain;

  @ApiPropertyOptional({ enum: ImplementRequirement, default: ImplementRequirement.NONE })
  @IsOptional()
  @IsEnum(ImplementRequirement)
  implementRequirement?: ImplementRequirement;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isAssignable?: boolean;

  @ApiPropertyOptional({ example: 250, default: 250 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  defaultMaintenanceHours?: number;

  @ApiPropertyOptional({ example: 12.5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  defaultFuelQuotaRate?: number | null;

  @ApiPropertyOptional({ enum: FuelQuotaUnit })
  @IsOptional()
  @IsEnum(FuelQuotaUnit)
  defaultFuelQuotaUnit?: FuelQuotaUnit | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;
}

export class UpdateVehicleTypeDto extends PartialType(CreateVehicleTypeDto) {
  @ApiPropertyOptional({ enum: ['ALL_LINKED'] })
  @IsOptional()
  @IsIn(['ALL_LINKED'])
  linkedAssetMove?: 'ALL_LINKED';
}

export class ImportVehicleTypeItemDto extends CreateVehicleTypeDto {
  @IsOptional() @IsString() @MaxLength(191)
  referenceTypeCode?: string;

  @IsOptional() @IsISO8601()
  expectedUpdatedAt?: string;
}

export class ImportVehicleTypesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1000)
  @ValidateNested({ each: true }) @Type(() => ImportVehicleTypeItemDto)
  items: ImportVehicleTypeItemDto[];
}

export class VehicleTypeFilterDto {
  @ApiPropertyOptional({ enum: [KOUN_MOM_SUMMARY_SOURCE, LP_DP_REPORT_SOURCE] })
  @IsOptional()
  @IsIn([KOUN_MOM_SUMMARY_SOURCE, LP_DP_REPORT_SOURCE])
  catalogSource?: typeof KOUN_MOM_SUMMARY_SOURCE | typeof LP_DP_REPORT_SOURCE;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @Transform(({ obj, key }) => {
    const raw = obj ? obj[key] : undefined;
    if (raw === 'true' || raw === true || raw === 1 || raw === '1') return true;
    if (raw === 'false' || raw === false || raw === 0 || raw === '0') return false;
    return undefined;
  })
  active?: boolean;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  parentId?: number;
}
