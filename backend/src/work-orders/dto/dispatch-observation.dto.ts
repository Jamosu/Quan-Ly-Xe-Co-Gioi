import { Type } from 'class-transformer';
import { IsDate, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';
export class DispatchObservationDto {
  @Type(() => Number) @IsInt() @Min(1) managementUnitId: number;
  @IsString() @IsNotEmpty() catalogJobId: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) vehicleId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) driverId?: number;
  @Type(() => Date) @IsDate() startAt: Date;
  @Type(() => Date) @IsDate() endAt: Date;
  @IsOptional() @IsString() @MaxLength(4000) note?: string;
}
