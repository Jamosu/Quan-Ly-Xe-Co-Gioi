import { ApiPropertyOptional } from '@nestjs/swagger';
import { AlertCategory, AlertRuleStatus, AlertSeverity } from '@prisma/client';
import { IsEnum, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateAlertRuleDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(191)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ enum: AlertSeverity })
  @IsOptional()
  @IsEnum(AlertSeverity)
  severity?: AlertSeverity;

  @ApiPropertyOptional({ enum: AlertRuleStatus })
  @IsOptional()
  @IsEnum(AlertRuleStatus)
  status?: AlertRuleStatus;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  configJson?: Record<string, unknown>;
}

export class CreateAlertRuleDto extends UpdateAlertRuleDto {
  @IsString() @IsNotEmpty() @MaxLength(191) code: string;
  @IsString() @IsNotEmpty() @MaxLength(191) name: string;
  @IsEnum(AlertCategory) category: AlertCategory;
}
