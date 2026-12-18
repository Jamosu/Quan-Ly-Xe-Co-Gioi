import { Type } from 'class-transformer';
import { PickType } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsLatitude, IsLongitude, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';

export class GpsPeriodDto {
  @IsISO8601({ strict: true }) begin: string;
  @IsISO8601({ strict: true }) end: string;
}

export class GpsAlarmsDto extends GpsPeriodDto {
  @Type(() => Number) @IsInt() @Min(1) vehicleId: number;
  @IsOptional() @IsIn(['speed', 'geofence', 'offline', 'signal', 'other']) kind?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10) page: number = 1;
}

export class GpsReportAlertSummaryDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({ strict: true }) from: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({ strict: true }) to: string;
}

export class GpsFencePointDto {
  @IsNumber() @IsLatitude() lat: number;
  @IsNumber() @IsLongitude() lng: number;
}

export class GpsFenceDto {
  @IsString() @MaxLength(80) name: string;
  @IsIn(['circle', 'polygon', 'polyline']) type: 'circle' | 'polygon' | 'polyline';
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => GpsFencePointDto) points: GpsFencePointDto[];
  @IsOptional() @IsInt() @Min(200) @Max(5000) radius?: number;
  @IsArray() @ArrayMaxSize(100) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) vehicleIds: number[];
  @IsArray() @ArrayMaxSize(2) @ArrayUnique() @IsIn(['in', 'out'], { each: true }) alerts: string[];
  @IsOptional() @IsBoolean() active?: boolean;
  @ValidateIf((_object, value) => value !== undefined) @Matches(/^#[0-9a-fA-F]{6}$/) color?: string;
}

export class UpdateGpsFenceDto extends PickType(GpsFenceDto, ['name', 'type', 'points', 'radius', 'color'] as const) {
  @IsBoolean() active: boolean;
  @IsISO8601({ strict: true }) expectedUpdatedAt: string;
}
