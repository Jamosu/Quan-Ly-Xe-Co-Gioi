import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class SsoLoginDto {
  @ApiProperty({ description: 'JWT do Workspace THACO cấp khi người dùng mở ứng dụng' })
  @IsString()
  @IsNotEmpty({ message: 'Thiếu token đăng nhập từ Workspace' })
  @MaxLength(8192)
  token: string;
}
