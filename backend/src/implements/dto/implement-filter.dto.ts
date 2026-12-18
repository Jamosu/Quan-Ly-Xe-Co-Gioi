import { complexCodePattern } from '../../common/utils/active-complex';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { EquipmentUsageMode, ImplementCategory, VehicleStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { Matches, IsEnum, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { PaginationDto } from '../../common/dto/pagination.dto';

export class ImplementFilterDto extends PaginationDto {
  @ApiPropertyOptional({ description: 'Loại Xe/MMTB trong danh mục chung' })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  vehicleTypeId?: number;
  @ApiPropertyOptional({ description: 'Mã nhóm tài sản' })
  @IsOptional() @IsString()
  assetGroup?: string;

  @ApiPropertyOptional({ enum: ['KLH', 'THUÊ'] })
  @IsOptional() @IsIn(['KLH', 'THUÊ'])
  ownership?: 'KLH' | 'THUÊ';

  @ApiPropertyOptional({ enum: ['ACTIVE', 'EXPIRED', 'MISSING_DATES', 'PAUSED'] })
  @IsOptional() @IsIn(['ACTIVE', 'EXPIRED', 'MISSING_DATES', 'PAUSED'])
  rentalStatus?: 'ACTIVE' | 'EXPIRED' | 'MISSING_DATES' | 'PAUSED';

  @ApiPropertyOptional({ default: 50, description: 'Số lượng mục trên một trang' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number = 50;

  @ApiPropertyOptional({ enum: ImplementCategory, description: 'Loại nông cụ' })
  @IsOptional()
  @IsEnum(ImplementCategory)
  category?: ImplementCategory;

  @ApiPropertyOptional({ description: 'Mã Khu liên hợp hiện hành' })
  @IsOptional()
  @Matches(complexCodePattern)
  unit?: string;

  @ApiPropertyOptional({ enum: VehicleStatus, description: 'Trạng thái (Đang gắn/Trong kho/Bảo trì)' })
  @IsOptional()
  @IsEnum(VehicleStatus)
  status?: VehicleStatus;

  @ApiPropertyOptional({ description: 'ID xe đang gắn thiết bị' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  vehicleId?: number;

  @ApiPropertyOptional({ enum: EquipmentUsageMode })
  @IsOptional()
  @IsEnum(EquipmentUsageMode)
  usageMode?: EquipmentUsageMode;

  @ApiPropertyOptional({ enum: ['ALL', 'VEHICLE_RELATED', 'OTHER'] })
  @IsOptional()
  @IsIn(['ALL', 'VEHICLE_RELATED', 'OTHER'])
  assetScope?: 'ALL' | 'VEHICLE_RELATED' | 'OTHER';

  @ApiPropertyOptional({ description: 'ID nhân sự quản lý cơ giới đang được phân công' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  managerUserId?: number;

  @ApiPropertyOptional({ description: 'ID đơn vị sử dụng trong danh mục quản lý cơ giới' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  managementUnitId?: number;

  @ApiPropertyOptional({ description: 'Mã khu vực của xe đang gắn với nông cụ' })
  @IsOptional() @IsString()
  regionCode?: string;
}
