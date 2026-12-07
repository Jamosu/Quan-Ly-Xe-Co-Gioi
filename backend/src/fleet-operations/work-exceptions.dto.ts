import { Type } from 'class-transformer';
import { IsDefined, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested, Matches } from 'class-validator';
import { ExceptionConfig } from './work-exceptions.rules';
export class ExceptionConfigDto implements ExceptionConfig {
  @IsOptional() @IsNumber() @Min(0) @Max(24) gpsHoursTolerance?: number | null;
  @IsOptional() @IsNumber() @Min(0.01) @Max(1440) gpsMaxGapMinutes?: number | null;
  @IsOptional() @IsIn(['MONTH']) fuelPeriod: 'MONTH';
  @IsOptional() @IsNumber() @Min(0) fuelTolerancePercent: number | null;
}
export class SaveExceptionConfigDto {
  @IsString() @MaxLength(100) complexCode: string;
  @IsInt() @Min(0) expectedVersion: number;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom: string;
  @IsString() @MaxLength(2000) reason: string;
  @IsDefined() @ValidateNested() @Type(() => ExceptionConfigDto) config: ExceptionConfigDto;
}
export class ExceptionFilterDto {
  @IsOptional() @IsIn(['1']) byUnit?: '1';
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection?: 'asc' | 'desc' = 'asc';
  @IsOptional() @Matches(/^(VEHICLE|IMPLEMENT):[1-9]\d{0,9}$/) assetKey?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(9999) year?: number;
  @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsString() @MaxLength(191) q?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @IsOptional() @IsIn(['FUEL', 'MISSING', 'IDLE', 'CAPABILITY', 'PURPOSE', 'PRODUCTIVITY', 'GPS']) kind?: string;
  @IsOptional() @IsIn(['ACTIVE', 'VIOLATION', 'INSUFFICIENT', 'REVIEW', 'RESOLVED', 'NORMAL']) state?: string;
  @IsOptional() @IsIn(['ASSET', 'DRIVER']) subject?: 'ASSET' | 'DRIVER';
  @IsOptional() @IsIn(['SCHEDULE', 'REMINDER', 'ALERT', 'BOTH']) followUp?: 'SCHEDULE' | 'REMINDER' | 'ALERT' | 'BOTH';
}
