import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export class DispatchExportDto {
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection?: 'asc' | 'desc' = 'asc';
  @IsIn(['delivery', 'internal', 'production']) source: string;
  @IsIn(['all', 'page']) scope: 'all' | 'page';
  @IsOptional() @IsIn(['compact', 'full', 'diary']) format?: 'compact' | 'full' | 'diary' = 'compact';
  @ValidateIf(o => o.scope === 'all' && o.format !== 'diary' && o.fromDate === undefined && o.toDate === undefined) @Type(() => Number) @IsInt() @Min(1900) @Max(2100) year?: number;
  @ValidateIf(o => o.scope === 'page' || o.scope === 'all' && o.format !== 'diary' && (o.fromDate !== undefined || o.toDate !== undefined)) @Matches(/^\d{4}-\d{2}-\d{2}$/) fromDate?: string;
  @ValidateIf(o => o.scope === 'page' || o.scope === 'all' && o.format !== 'diary' && (o.fromDate !== undefined || o.toDate !== undefined)) @Matches(/^\d{4}-\d{2}-\d{2}$/) toDate?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsIn([15, 30, 50, 100, 200]) pageSize = 30;
  @IsOptional() @IsString() @MaxLength(100) unit = 'ALL';
  @IsOptional() @IsString() @MaxLength(200) equipmentCode?: string;
  @IsOptional() @IsString() @MaxLength(200) equipmentName?: string;
  @IsOptional() @IsString() @MaxLength(200) teamLeaderName?: string;
  @IsOptional() @IsString() @MaxLength(200) operatorName?: string;
  @IsOptional() @IsString() @MaxLength(200) workLocation?: string;
  @IsOptional() @IsString() @MaxLength(200) jobCode?: string;
  @IsOptional() @IsString() @MaxLength(200) jobName?: string;
  @IsOptional() @IsString() @MaxLength(20) diaryCode?: string;
}
