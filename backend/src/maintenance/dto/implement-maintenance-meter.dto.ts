import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, Min, ValidateIf } from 'class-validator';

export class ImplementMaintenanceMeterDto {
  @ApiPropertyOptional({ description: 'Giờ máy thực tế tích lũy của nông cụ' })
  @ValidateIf((_, value) => value !== undefined) @IsNumber() @Min(0)
  totalMachineHours?: number;

  @ApiPropertyOptional({ description: 'Số km thực tế tích lũy của nông cụ' })
  @ValidateIf((_, value) => value !== undefined) @IsNumber() @Min(0)
  odoKm?: number;
}
