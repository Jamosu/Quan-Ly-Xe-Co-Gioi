import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min, ValidateIf } from 'class-validator';

export class VehicleMaintenanceStandardsDto {
  @ApiProperty({ nullable: true, description: 'Một bộ giờ máy, hoặc null để bỏ chọn' })
  @ValidateIf((_object, value) => value !== null)
  @IsInt()
  @Min(1)
  hourStandardId: number | null;

  @ApiProperty({ nullable: true, description: 'Một bộ km, hoặc null để bỏ chọn' })
  @ValidateIf((_object, value) => value !== null)
  @IsInt()
  @Min(1)
  kmStandardId: number | null;
}
