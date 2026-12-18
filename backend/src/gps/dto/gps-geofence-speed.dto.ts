import { IsDefined, IsNumber, Min, ValidateIf } from 'class-validator';

export class GpsGeofenceSpeedDto {
  @ValidateIf((_object, value) => value !== null) @IsDefined() @IsNumber() @Min(0)
  minSpeedKmH: number | null;

  @ValidateIf((_object, value) => value !== null) @IsDefined() @IsNumber() @Min(0)
  maxSpeedKmH: number | null;
}
