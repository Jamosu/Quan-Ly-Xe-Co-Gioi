import { Type } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, Min } from 'class-validator';

export class DispatchSheetStartDto {
  @IsIn(['HOURS', 'KM']) meterType: 'HOURS' | 'KM';
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) meterStart?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) fuelRate?: number;
}
