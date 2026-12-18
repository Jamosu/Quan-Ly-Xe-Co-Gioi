import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RentalState } from '@prisma/client';
import { IsEnum, IsISO8601, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class RentalFieldsDto {
  @ApiPropertyOptional({ description: 'Số hợp đồng thuê; bắt buộc với hồ sơ thuê tạo mới' })
  @IsOptional() @IsString() @MaxLength(191)
  rentalContractNumber?: string;

  @ApiPropertyOptional({ description: 'Đơn vị cho thuê xe' })
  @IsOptional() @IsString() @MaxLength(191)
  rentalContractor?: string;

  @ApiPropertyOptional({ example: '2026-10-16' })
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/)
  rentalStartDate?: string;

  @ApiPropertyOptional({ example: '2027-10-15' })
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/)
  rentalEndDate?: string;

  @ApiPropertyOptional({ enum: RentalState })
  @IsOptional() @IsEnum(RentalState)
  rentalState?: RentalState;
}

export class PauseRentalDto {
  @ApiProperty({ description: 'updatedAt của hồ sơ đang được xem' })
  @IsISO8601()
  expectedUpdatedAt: string;
}

export class RenewRentalDto extends PauseRentalDto {
  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(191)
  rentalContractNumber?: string;

  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(191)
  rentalContractor?: string;

  @ApiPropertyOptional({ example: '2026-10-16' })
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/)
  rentalStartDate?: string;

  @ApiProperty({ example: '2027-10-15' })
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/)
  rentalEndDate: string;
}

export class ContractorHistoryDto {
  @IsString() @MaxLength(191)
  name: string;
}
