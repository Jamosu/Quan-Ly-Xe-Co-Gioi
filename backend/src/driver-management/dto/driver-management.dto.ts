import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Min, ValidateIf } from 'class-validator';
import { DriverManagementLevel, DriverManagementUnitStatus, DriverManagementUnitType, ManagementUnitManagerType } from '@prisma/client';

export class DriverManagementUnitFilterDto {
  @ApiPropertyOptional() @IsOptional() @IsString() complexCode?: string;
  @ApiPropertyOptional({ enum: DriverManagementLevel }) @IsOptional() @IsEnum(DriverManagementLevel) level?: DriverManagementLevel;
  @ApiPropertyOptional({ enum: DriverManagementUnitType }) @IsOptional() @IsEnum(DriverManagementUnitType) unitType?: DriverManagementUnitType;
  @ApiPropertyOptional({ enum: DriverManagementUnitStatus }) @IsOptional() @IsEnum(DriverManagementUnitStatus) status?: DriverManagementUnitStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() search?: string;
}

export class CreateDriverManagementUnitDto {
  @ApiPropertyOptional({ type: [Number] }) @IsOptional() @IsArray() @ArrayNotEmpty() @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) depotIds?: number[];
  @ApiProperty() @IsString() @IsNotEmpty() complexCode: string;
  @ApiProperty() @IsString() @IsNotEmpty() code: string;
  @ApiProperty() @IsString() @IsNotEmpty() name: string;
  @ApiProperty({ enum: DriverManagementLevel }) @IsEnum(DriverManagementLevel) level: DriverManagementLevel;
  @ApiProperty({ enum: DriverManagementUnitType }) @IsEnum(DriverManagementUnitType) unitType: DriverManagementUnitType;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) parentId?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) mainDepotId?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() managerName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() managerPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
}

export class UpdateDriverManagementUnitDto {
  @ValidateIf((_, value) => value !== undefined) @IsArray() @ArrayMaxSize(200) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) plannerEmployeeIds?: number[];
  @ValidateIf((_, value) => value !== undefined) @IsArray() @ArrayMaxSize(200) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) expectedPlannerEmployeeIds?: number[];
  @ApiPropertyOptional({ type: [Number] }) @IsOptional() @IsArray() @ArrayNotEmpty() @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) depotIds?: number[];
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined && value !== null) @Type(() => Number) @IsInt() @Min(1) managerEmployeeId?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() replaceExisting?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() reason?: string;
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== undefined && value !== null) @Type(() => Number) @IsInt() @Min(1) expectedEmployeeId?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() name?: string;
  @ApiPropertyOptional({ enum: DriverManagementUnitType }) @IsOptional() @IsEnum(DriverManagementUnitType) unitType?: DriverManagementUnitType;
  @ApiPropertyOptional({ enum: DriverManagementUnitStatus }) @IsOptional() @IsEnum(DriverManagementUnitStatus) status?: DriverManagementUnitStatus;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) mainDepotId?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() managerName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() managerPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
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
