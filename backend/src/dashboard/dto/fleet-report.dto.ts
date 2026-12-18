import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsIn, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

export class FleetReportDto {
  @ApiProperty({ enum: ['day', 'week', 'month', 'year', 'custom'] })
  @IsIn(['day', 'week', 'month', 'year', 'custom'])
  period: 'day' | 'week' | 'month' | 'year' | 'custom';

  @ApiPropertyOptional({ example: '2026-10-09', description: 'Bắt buộc nếu không chọn khoảng tùy chọn' })
  @ValidateIf((filter: FleetReportDto) => filter.period !== 'custom')
  @IsDateString()
  anchorDate?: string;

  @ApiPropertyOptional({ example: '2026-10-01' })
  @ValidateIf((filter: FleetReportDto) => filter.period === 'custom')
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-10-09' })
  @ValidateIf((filter: FleetReportDto) => filter.period === 'custom')
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ enum: ['day', 'month', 'year'], description: 'Đơn vị gom số liệu cho khoảng tùy chọn' })
  @IsOptional()
  @IsIn(['day', 'month', 'year'])
  bucket?: 'day' | 'month' | 'year';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  complexCode?: string;

  @ApiPropertyOptional({ description: 'Mã khu vực lưu trên hồ sơ xe' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  regionCode?: string;
}
