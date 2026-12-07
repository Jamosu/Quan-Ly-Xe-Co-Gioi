import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, ValidateIf } from 'class-validator';

export class GpsConnectionDto {
  @ApiProperty({ nullable: true, description: 'IMEI cần ghép; null để ngắt kết nối' })
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Matches(/^\d{15}$/)
  imei!: string | null;

  @ApiProperty({ nullable: true, description: 'IMEI hiện tại người dùng đã xem; null khi chưa ghép' })
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Matches(/^\d{15}$/)
  expectedImei!: string | null;
}
