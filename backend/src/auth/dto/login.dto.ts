import { ApiProperty } from '@nestjs/swagger';
import { Application } from '@prisma/client';
import { IsEnum, IsOptional, IsNotEmpty, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @IsOptional() @IsEnum(Application)
  application?: Application;
  @ApiProperty({ example: 'admin', description: 'Tên đăng nhập' })
  @IsNotEmpty({ message: 'Tên đăng nhập không được để trống' })
  @IsString()
  username: string;

  @ApiProperty({ example: 'Thaco@123', description: 'Mật khẩu' })
  @IsNotEmpty({ message: 'Mật khẩu không được để trống' })
  @IsString()
  @MinLength(3, { message: 'Mật khẩu phải có ít nhất 3 ký tự' })
  password: string;
}
