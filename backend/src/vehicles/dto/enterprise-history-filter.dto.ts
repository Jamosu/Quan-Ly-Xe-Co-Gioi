import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

export const ENTERPRISE_HISTORY_KINDS = ['ALLOCATION', 'TRANSFER', 'BORROWING', 'ADMIN_BASELINE'] as const;
export type EnterpriseHistoryKind = typeof ENTERPRISE_HISTORY_KINDS[number];

export class EnterpriseHistoryFilterDto {
  @IsOptional() @IsIn(ENTERPRISE_HISTORY_KINDS) kind?: EnterpriseHistoryKind;
  @IsOptional() @IsString() @MaxLength(40) stage?: string;
  @IsOptional() @IsString() @MaxLength(120) search?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(2147483647) unitId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(2147483647) vehicleId?: number;
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection: 'asc' | 'desc' = 'asc';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(2147483647) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(250) limit = 30;
}

