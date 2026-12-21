import {
  ValidateIf,
  ArrayNotEmpty,
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { PartialType } from "@nestjs/swagger";

export class CreatePermissionGroupDto {
  @IsString() @Matches(/^[A-Z0-9_-]{2,60}$/) code: string;
  @IsString() @IsNotEmpty() @MaxLength(191) name: string;
  @IsString() @IsOptional() @MaxLength(2000) description?: string;
  @IsBoolean() @IsOptional() isActive?: boolean;
  @IsObject() permissions: Record<string, string[]>;
}
export class UpdatePermissionGroupDto extends PartialType(
  CreatePermissionGroupDto,
) {}
export class AccountPermissionsDto {
  @IsInt() @Min(1) groupId: number;
  @IsInt() @Min(0) revision: number;
  @IsObject() permissions: Record<string, string[]>;
}
export class UpdateUnitRegionScopeDto {
  @IsInt() @Min(1) accountId: number;
  @IsArray() @ArrayMaxSize(500) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) expectedUnitIds: number[];
  @IsArray() @ArrayMaxSize(500) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) managementUnitIds: number[];
}
export class AssignPermissionGroupDto {
  @IsOptional() @IsInt() @Min(1) employeeRecordId?: number;
  @IsOptional() @IsString() @MaxLength(191) @Matches(/^(?:[a-zA-Z0-9._-]{3,100}|[^\s@]+@[^\s@]+\.[^\s@]+)$/) username?: string;
  @IsOptional() @IsString() @MaxLength(191) @Matches(/\S/) fullName?: string;
  @IsOptional() @IsString() @MaxLength(30) expectedSoftwareRole?: string;
  @IsOptional() @IsArray() @ArrayNotEmpty() @ArrayUnique() @Matches(/^[\w-]{1,100}$/, { each: true }) complexes?: string[];
  @IsOptional() @IsIn(['UNIT', 'COMPLEX']) scopeLevel?: 'UNIT' | 'COMPLEX';
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) managementUnitIds?: number[];
  @IsOptional() @IsString() @MaxLength(191) enterpriseId?: string;
  @IsInt() @Min(1) groupId: number;
}
/** Approve a Workspace SSO access request: employee (when not linked yet), group and area in one step. */
export class ApproveSsoRequestDto {
  @IsOptional() @IsBoolean() useInitialPassword?: boolean;
  @ValidateIf((dto, value) => dto.useInitialPassword !== true || value !== undefined)
  @IsString() @MinLength(6) @MaxLength(128) @Matches(/\S/) password?: string;
  @IsOptional() @IsArray() @ArrayNotEmpty() @ArrayUnique() @Matches(/^[\w-]{1,100}$/, { each: true }) complexes?: string[];
  @IsOptional() @IsInt() @Min(1) employeeRecordId?: number;
  /** Without an employee record: the KLH of the account and, optionally, a corrected display name. */
  @IsOptional() @IsString() @Matches(/^[\w-]{1,100}$/) complexCode?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(191) fullName?: string;
  @IsInt() @Min(1) groupId: number;
  @IsIn(['UNIT', 'COMPLEX']) scopeLevel: 'UNIT' | 'COMPLEX';
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) managementUnitIds?: number[];
  @IsOptional() @IsString() @MaxLength(191) enterpriseId?: string;
}
export class RejectSsoRequestDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
export class CreateEntryAccountDto {
  @IsOptional() @IsString() @MaxLength(191) enterpriseId?: string;
  @IsOptional() @IsString() @MaxLength(30) expectedSoftwareRole?: string;
  @IsOptional() @IsInt() @Min(1) employeeRecordId?: number;
  @IsOptional() @IsIn(['FARM_MANAGER','WORKSHOP_MANAGER','DRIVER']) role?: 'FARM_MANAGER'|'WORKSHOP_MANAGER'|'DRIVER';
  @IsString() @MaxLength(191) @Matches(/^(?:[a-zA-Z0-9._-]{3,100}|[^\s@]+@[^\s@]+\.[^\s@]+)$/) username: string;
  @IsString() @IsNotEmpty() @MaxLength(191) fullName: string;
  @IsOptional() @IsBoolean() useInitialPassword?: boolean;
  @ValidateIf((dto, value) => dto.useInitialPassword !== true || value !== undefined)
  @IsString() @MinLength(6) @MaxLength(128) @Matches(/\S/) password?: string;
  @IsInt() @Min(1) groupId: number;
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @Matches(/^[\w-]{1,100}$/, { each: true })
  complexes: string[];
  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  @IsOptional()
  managementUnitIds?: number[];
}
