import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MaintenanceAlertTier, MaintenanceStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDate, IsInt, IsNumber, IsObject, IsOptional, IsString, Min } from 'class-validator';

export class CreateMaintenanceDto {
  @ApiPropertyOptional({ description: 'Nội dung tiếp nhận bảo dưỡng do nhân sự nhập' })
  @IsOptional() @IsString()
  issueDescription?: string;

  @ApiPropertyOptional({ description: 'Kỳ BDC2 được tạo từ lịch nhắc bảo dưỡng' })
  @IsOptional()
  @IsNumber()
  occurrenceId?: number;

  @ApiPropertyOptional({ example: 1, description: 'ID phương tiện cần bảo dưỡng' })
  @IsOptional() @IsInt() @Min(1)
  vehicleId?: number;

  @ApiPropertyOptional({ description: 'ID nông cụ cần bảo dưỡng' })
  @IsOptional() @IsInt() @Min(1)
  implementId?: number;

  @ApiPropertyOptional({ example: 252.5, description: 'Số giờ máy thực tế lúc đưa vào bảo dưỡng' })
  @IsOptional()
  @IsNumber()
  currentHours?: number;

  @ApiPropertyOptional({ example: 210500, description: 'ODO thực tế lúc đưa xe vào bảo dưỡng' })
  @IsOptional()
  @IsNumber()
  currentKm?: number;

  @ApiPropertyOptional({
    example: {
      check1_engine_oil: true,
      check2_oil_filter: true,
      check3_fuel_filter: false,
      check4_air_cleaner: true,
      check5_hydraulic_oil: true,
      check6_transmission_oil: true,
      check7_cooling_system: true,
      check8_fan_belt_tension: true,
      check9_greasing_points: true,
      check10_battery_terminals: true,
      check11_brakes_steering: true,
      check12_tire_pressure_tighten: true,
    },
    description: '12 Hạng mục kiểm tra kỹ thuật (Checklist JSON)',
  })
  @IsOptional()
  @IsObject()
  checklistJson?: Record<string, boolean>;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  plannedStartAt?: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  plannedEndAt?: Date;
}
