import { ApiPropertyOptional } from '@nestjs/swagger';
import { AlertCategory, AlertSeverity, AlertStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDate, IsEnum, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class AlertFilterDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  page = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  limit = 20;

  @ApiPropertyOptional({ enum: ['1'], description: 'Lấy một danh sách cảnh báo chưa đọc cho mỗi nhóm trên chuông thông báo' })
  @IsIn(['1'])
  @IsOptional()
  bell?: '1';

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  complexCode?: string;

  @ApiPropertyOptional({ enum: AlertCategory })
  @IsEnum(AlertCategory)
  @IsOptional()
  category?: AlertCategory;

  @ApiPropertyOptional({ enum: ['MAINTENANCE', 'DIARY', 'DISPATCH'] })
  @IsIn(['MAINTENANCE', 'DIARY', 'DISPATCH'])
  @IsOptional()
  purpose?: 'MAINTENANCE' | 'DIARY' | 'DISPATCH';

  @ApiPropertyOptional({ enum: ['1'] })
  @IsIn(['1'])
  @IsOptional()
  overview?: '1';

  @ApiPropertyOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  id?: number;

  @ApiPropertyOptional({ enum: AlertSeverity })
  @IsEnum(AlertSeverity)
  @IsOptional()
  severity?: AlertSeverity;

  @ApiPropertyOptional({ enum: AlertStatus })
  @IsEnum(AlertStatus)
  @IsOptional()
  status?: AlertStatus;

  @ApiPropertyOptional({ enum: ['ALL', 'UNREAD', 'READ'], default: 'ALL' })
  @IsIn(['ALL', 'UNREAD', 'READ'])
  @IsOptional()
  readState: 'ALL' | 'UNREAD' | 'READ' = 'ALL';

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @IsIn(['asc', 'desc'])
  @IsOptional()
  sortDirection?: 'asc' | 'desc';

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @Type(() => Date)
  @IsDate()
  @IsOptional()
  from?: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @Type(() => Date)
  @IsDate()
  @IsOptional()
  to?: Date;
}
