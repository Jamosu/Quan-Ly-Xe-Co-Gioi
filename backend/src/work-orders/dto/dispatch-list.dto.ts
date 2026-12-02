import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
export class DispatchListDto {
  @IsOptional() @IsString() unitName?: string;
  @IsOptional() @IsString() equipmentCode?: string;
  @IsOptional() @IsString() equipmentName?: string;
  @IsOptional() @IsString() operatorName?: string;
  @IsOptional() @IsString() teamLeaderName?: string;
  @IsOptional() @IsString() workLocation?: string;
  @IsOptional() @IsString() jobCode?: string;
  @IsOptional() @IsString() jobName?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString({ strict: true }) to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @IsOptional() @IsString() jobGroupId?: string;
  @IsOptional() @IsString() complexCode?: string;
  @IsOptional() @IsString() regionCode?: string;
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() type?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
