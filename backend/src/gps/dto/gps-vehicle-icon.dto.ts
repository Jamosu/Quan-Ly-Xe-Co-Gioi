import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, Length, MaxLength } from 'class-validator';

export class GpsVehicleIconDto {
  @ApiProperty() @IsString() @Length(1, 191)
  name: string;

  @ApiProperty() @IsBoolean()
  enabled: boolean;

  @ApiPropertyOptional({ description: 'PNG/WebP base64 tối đa 64 KB; null khôi phục hình gốc' })
  @IsOptional() @IsString() @MaxLength(90000)
  imageDataUrl?: string | null;
}
