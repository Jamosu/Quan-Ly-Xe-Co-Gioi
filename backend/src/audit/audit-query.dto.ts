import { Type } from 'class-transformer';
import { IsIn, IsDateString, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { AUDIT_EVENTS } from './audit-activity';

export class AuditQueryDto {
  @IsOptional() @IsIn(['asc', 'desc']) sortDirection?: 'asc' | 'desc' = 'asc';
  @IsDateString() @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) from: string;
  @IsDateString() @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/) to: string;
  @IsOptional() @IsString() @MaxLength(100) actor?: string;
  @IsOptional() @IsString() @MaxLength(100) action?: string;
  @IsOptional() @IsIn(AUDIT_EVENTS) event?: typeof AUDIT_EVENTS[number];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit = 30;
}
