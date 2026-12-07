import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsInt, IsOptional, Min } from 'class-validator';

export class InitialFleetUnitDto {
  @ApiPropertyOptional({description:'Đơn vị sử dụng ban đầu, chỉ dùng khi import hồ sơ mới'})
  @IsOptional() @Type(()=>Number) @IsInt() @Min(1)
  initialUnitId?:number;

  @ApiPropertyOptional({description:'Ngày tiếp nhận ban đầu nếu nguồn có thông tin; không tự lấy ngày nhập'})
  @IsOptional() @Type(()=>Date) @IsDate()
  initialUnitDate?:Date;
}
