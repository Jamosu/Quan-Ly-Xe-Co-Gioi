import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role, Unit } from '@prisma/client';
import { IsBoolean, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Min, MinLength } from 'class-validator';

export class CreateUserDto {
  @ApiProperty() @IsInt() @Min(1) employeeRecordId: number;
  @ApiPropertyOptional({ example: 'TX-NT1-008', description: 'Mã nhân sự / Mã TX' })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiProperty({ example: 'driver.hung', description: 'Tên tài khoản' })
  @IsNotEmpty({ message: 'Tên đăng nhập không được để trống' })
  @IsString()
  username: string;

  @ApiProperty({ example: 'Thaco@123', default: 'Thaco@123', description: 'Mật khẩu khởi tạo' })
  @IsNotEmpty()
  @IsString()
  @MinLength(6)
  password: string = 'Thaco@123';

  @ApiProperty({ example: 'Lê Văn Hùng', description: 'Họ và tên' })
  @IsNotEmpty()
  @IsString()
  fullName: string;

  @ApiPropertyOptional({ description: 'Chức danh lưu trong hồ sơ nhân sự, độc lập với quyền đăng nhập' })
  @IsOptional()
  @IsString()
  position?: string;

  @ApiPropertyOptional({ example: '0977889900' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiProperty({ enum: Role, default: Role.DRIVER })
  @IsEnum(Role)
  role: Role;

  @ApiProperty({ enum: Unit, default: Unit.KOUN_MOM })
  @IsEnum(Unit)
  unit: Unit;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  avatarUrl?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
