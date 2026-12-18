import { complexCodePattern } from '../../common/utils/active-complex';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { Matches, IsDate, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { WorkOrderCategory } from '@prisma/client';

export class PreparationContextDto {
  @ApiProperty({ description: 'ID xí nghiệp/khu vực quản lý' })
  @Type(() => Number)
  @IsInt()
  managementUnitId: number;

  @ApiProperty({ enum: WorkOrderCategory })
  @IsEnum(WorkOrderCategory)
  category: WorkOrderCategory;

  @ApiProperty({ description: 'Mã Khu liên hợp hiện hành' })
  @Matches(complexCodePattern)
  unit: string;

  @ApiProperty({ description: 'Mã khu liên hợp cụ thể của lệnh' })
  @IsString()
  @IsNotEmpty()
  complexCode: string;

  @ApiProperty({ type: String, format: 'date-time' })
  @Type(() => Date)
  @IsDate()
  startAt: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  @Type(() => Date)
  @IsDate()
  endAt: Date;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  excludeWorkOrderId?: number;

  @ApiPropertyOptional({ description: 'Xe đã chọn để lọc nông cụ tương thích' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  vehicleId?: number;
}
