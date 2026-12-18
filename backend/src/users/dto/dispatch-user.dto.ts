import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class DispatchUserDto {
  @IsString() @IsNotEmpty() @MaxLength(100) username: string;
  @IsString() @IsNotEmpty() @MaxLength(255) fullName: string;
  @IsOptional() @IsString() @MinLength(8) password?: string;
  @IsIn(['SUPER_ADMIN', 'FARM_MANAGER']) role: 'SUPER_ADMIN' | 'FARM_MANAGER';
  @IsBoolean() isActive: boolean;
  @IsArray() @ArrayUnique() @ArrayMaxSize(100) @Type(() => Number) @IsInt({ each: true }) @Min(1, { each: true }) managementUnitIds: number[];
}
