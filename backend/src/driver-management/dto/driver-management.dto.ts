import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Min, ValidateIf, MaxLength, ValidateNested } from 'class-validator';
import { DriverManagementLevel, DriverManagementUnitStatus, DriverManagementUnitType, ManagementUnitManagerType } from '@prisma/client';

// Archived rows may still hold DOI. Never offer it for new assignments.
const unitTypes = Object.values(DriverManagementUnitType).filter(type => type !== 'DOI');

export class DriverManagementUnitFilterDto {
  @ApiPropertyOptional() @IsOptional() @IsString() complexCode?: string;
  @ApiPropertyOptional({ enum: DriverManagementLevel }) @IsOptional() @IsEnum(DriverManagementLevel) level?: DriverManagementLevel;
  @ApiPropertyOptional({ enum: unitTypes }) @IsOptional() @IsIn(unitTypes) unitType?: DriverManagementUnitType;
  @ApiPropertyOptional({ enum: DriverManagementUnitStatus }) @IsOptional() @IsEnum(DriverManagementUnitStatus) status?: DriverManagementUnitStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() search?: string;
}

class EnterpriseRegionSnapshotDto {
  @IsString() @IsNotEmpty() @MaxLength(191) enterpriseId: string;
  @ValidateIf((_object, value) => value !== null) @IsString() @MaxLength(191) regionCatalogId: string | null;
}
export class AssignRegionEnterprisesDto {
  @IsArray() @ArrayMaxSize(1000) @ArrayUnique() @IsString({ each: true }) @MaxLength(191, { each: true }) enterpriseIds: string[];
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => EnterpriseRegionSnapshotDto) expectedAssignments: EnterpriseRegionSnapshotDto[];
}

export class CreateDriverManagementUnitDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() regionCatalogId?: string;
  @ApiPropertyOptional({ type: [Number] }) @IsOptional() @IsArray() @ArrayNotEmpty() @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) depotIds?: number[];
  @ApiProperty() @IsString() @IsNotEmpty() complexCode: string;
  @ApiProperty() @IsString() @IsNotEmpty() code: string;
  @ApiProperty() @IsString() @IsNotEmpty() name: string;
  @ApiProperty({ enum: DriverManagementLevel }) @IsEnum(DriverManagementLevel) level: DriverManagementLevel;
  @ApiProperty({ enum: unitTypes }) @IsIn(unitTypes) unitType: DriverManagementUnitType;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) parentId?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) mainDepotId?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() managerName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() managerPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
}

export class UpdateDriverManagementUnitDto {
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined) @IsString() @IsNotEmpty() @MaxLength(191) code?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() regionCatalogId?: string;
  @ValidateIf((_, value) => value !== undefined) @IsArray() @ArrayMaxSize(200) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) plannerEmployeeIds?: number[];
  @ValidateIf((_, value) => value !== undefined) @IsArray() @ArrayMaxSize(200) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) expectedPlannerEmployeeIds?: number[];
  @ApiPropertyOptional({ type: [Number] }) @IsOptional() @IsArray() @ArrayNotEmpty() @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) depotIds?: number[];
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined && value !== null) @Type(() => Number) @IsInt() @Min(1) managerEmployeeId?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() replaceExisting?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() reason?: string;
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined && value !== null) @Type(() => Number) @IsInt() @Min(1) expectedEmployeeId?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() name?: string;
  @ApiPropertyOptional({ enum: unitTypes }) @IsOptional() @IsIn(unitTypes) unitType?: DriverManagementUnitType;
  @ApiPropertyOptional({ enum: DriverManagementUnitStatus }) @IsOptional() @IsEnum(DriverManagementUnitStatus) status?: DriverManagementUnitStatus;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) mainDepotId?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() managerName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() managerPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
}

export class ConfigureMechanicalUnitDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @IsOptional() @IsString() @IsNotEmpty() regionCatalogId?: string;
  @IsArray() @ArrayNotEmpty() @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) depotIds: number[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) mainDepotId?: number;
}

export class AssignDriverManagementDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) driverId: number;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) managementUnitId: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) teamUnitId?: number;
  @ApiPropertyOptional() @IsOptional() @IsDateString() effectiveFrom?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() reason?: string;
}

export class CreateDriverManagementScopeDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) userId: number;
  @ApiProperty() @IsString() @IsNotEmpty() complexCode: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() canManageCatalog?: boolean;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() canAssignDrivers?: boolean;
}

export class ManagerAssignmentFilterDto {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) managerUserId?: number;
  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() includeHistory?: boolean;
}

export class CreateManagerAssignmentDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) managementUnitId: number;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) managerUserId: number;
  @ApiPropertyOptional({ enum: ManagementUnitManagerType, default: ManagementUnitManagerType.PRIMARY })
  @IsOptional() @IsEnum(ManagementUnitManagerType) managerType?: ManagementUnitManagerType;
  @ApiProperty() @IsDateString() effectiveFrom: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() effectiveTo?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() legacyCatalogId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() reason?: string;
}

export class EndManagerAssignmentDto {
  @ApiPropertyOptional() @IsOptional() @IsDateString() effectiveTo?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() reason?: string;
}
