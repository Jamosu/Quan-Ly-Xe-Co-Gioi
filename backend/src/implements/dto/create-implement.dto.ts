import { complexCodePattern } from '../../common/utils/active-complex';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EquipmentUsageMode, ImplementCategory, VehicleStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { Matches, IsArray, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsObject, ValidateNested } from 'class-validator';
import { FleetCatalogAttributesDto } from '../../common/dto/fleet-catalog-attributes.dto';
import { RentalFieldsDto } from '../../common/dto/rental.dto';

export class CreateImplementDto extends RentalFieldsDto {
  @ApiPropertyOptional({ description: 'Loại Xe/MMTB trong danh mục chung' })
  @IsOptional() @Type(() => Number) @IsInt()
  vehicleTypeId?: number;
  @ApiPropertyOptional({ description: 'Mã nhóm tài sản trong VEHICLE_GROUP' })
  @IsOptional() @IsString()
  assetGroup?: string;
  @ApiPropertyOptional({ type: FleetCatalogAttributesDto })
  @IsOptional() @IsObject() @ValidateNested() @Type(() => FleetCatalogAttributesDto)
  catalogAttributes?: FleetCatalogAttributesDto;
  @ApiProperty({ example: 'TB-DC-04', description: 'Mã nông cụ' })
  @IsNotEmpty()
  @IsString()
  code: string;

  @ApiProperty({ example: 'Dàn cày 4 chảo Kubota 26 inch', description: 'Tên nông cụ' })
  @IsNotEmpty()
  @IsString()
  name: string;

  @ApiProperty({ enum: ImplementCategory, default: ImplementCategory.DAN_CAY })
  @IsEnum(ImplementCategory)
  category: ImplementCategory;

  @ApiPropertyOptional({ description: 'Mã Khu liên hợp hiện hành' })
  @IsOptional()
  @Matches(complexCodePattern)
  unit?: string;

  @ApiPropertyOptional({ enum: VehicleStatus, default: VehicleStatus.CHO_PHAN_CONG })
  @IsOptional()
  @IsEnum(VehicleStatus)
  status?: VehicleStatus;

  @ApiPropertyOptional({ example: 'Cày lật đất tầng sâu 30-35cm trước khi lên luống chuối' })
  @IsOptional()
  @IsString()
  standardPurpose?: string;

  @ApiPropertyOptional({ example: 'Nguyễn Tấn Triều' })
  @IsOptional()
  @IsString()
  managerName?: string;

  @ApiPropertyOptional({ example: 'Lô 85 DP4' })
  @IsOptional()
  @IsString()
  gatheringLocation?: string;

  @ApiPropertyOptional({ example: '05974160290' })
  @IsOptional()
  @IsString()
  managerPhone?: string;

  @ApiPropertyOptional({ enum: EquipmentUsageMode, default: EquipmentUsageMode.UNCLASSIFIED })
  @IsOptional()
  @IsEnum(EquipmentUsageMode)
  usageMode?: EquipmentUsageMode;

  @ApiPropertyOptional({ description: 'Tên nhóm gốc trong workbook' })
  @IsOptional()
  @IsString()
  sourceGroup?: string;

  @ApiPropertyOptional({ example: 'CGTC DP', description: 'Đơn vị sử dụng theo workbook' })
  @IsOptional()
  @IsString()
  assignedUnitCode?: string;

  @ApiPropertyOptional({ type: [Number], description: 'Các VehicleType được phép gắn thiết bị này' })
  @IsOptional()
  @IsArray()
  @Type(() => Number)
  @IsInt({ each: true })
  compatibleVehicleTypeIds?: number[];
}
