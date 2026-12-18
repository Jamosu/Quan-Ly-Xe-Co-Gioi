import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { PartialType, PickType } from '@nestjs/swagger';

export class WorkLocationInputDto {
  @IsOptional() @IsString() @MaxLength(191) workLocationId?: string;
  @IsOptional() @IsBoolean() proposeWorkLocation?: boolean;
}
export class WorkLocationQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @IsOptional() @IsIn(['PENDING', 'APPROVED', 'REJECTED']) status?: string;
  @IsOptional() @IsString() @MaxLength(191) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 30;
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection: 'asc' | 'desc' = 'asc';
}
export class ProposeWorkLocationDto {
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number;
  @IsOptional() @IsInt() @Min(1) geofenceRadiusM?: number;
  @IsInt() @Min(1) managementUnitId: number;
  @IsString() @MaxLength(191) name: string;
  @IsOptional() @IsString() @MaxLength(191) code?: string;
  @IsOptional() @IsString() @MaxLength(191) regionName?: string;
  @IsOptional() @IsString() @MaxLength(1000) address?: string;
}
export class ReviewWorkLocationEditsDto extends PartialType(PickType(ProposeWorkLocationDto, ['name', 'code', 'address', 'lat', 'lng', 'geofenceRadiusM'] as const)) {}
export class ReviewWorkLocationDto {
  @IsInt() @Min(1) expectedVersion: number;
  @IsIn(['approve', 'reject']) action: 'approve' | 'reject';
  @IsOptional() @IsString() @MaxLength(2000) reason?: string;
  @IsOptional() @IsObject() @ValidateNested() @Type(() => ReviewWorkLocationEditsDto) edits?: ReviewWorkLocationEditsDto;
}
export class ResubmitWorkLocationDto extends ProposeWorkLocationDto {
  @IsInt() @Min(1) expectedVersion: number;
}
