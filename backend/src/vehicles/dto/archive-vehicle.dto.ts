import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MinLength } from 'class-validator';

export class ArchiveVehicleDto {
  @ApiProperty({ example: 'Loại biên theo biên bản số 12/2026' })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(3)
  reason: string;
}
