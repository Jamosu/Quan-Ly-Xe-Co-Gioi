import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
export class ContactDto {
  @Type(() => Number) @IsInt() @Min(1) managementUnitId: number;
  @Type(() => Number) @IsInt() @Min(1) userId: number;
  @IsOptional() @IsIn(['XN', 'GNVC', 'COMPANY_CAR']) sourceCode?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) replaceContactId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) delegatesContactId?: number;
  @IsIn(['PRIMARY', 'BACKUP', 'DELEGATE']) contactRole: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveFrom: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) effectiveTo?: string;
  @IsString() @MaxLength(2000) reason: string;
}
export class ComplianceRemindDto {
  @Type(() => Number) @IsInt() @Min(1) managementUnitId: number;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) date: string;
}
export class RevokeContactDto { @IsString() @MaxLength(2000) reason: string; }
