import { IsIn, IsNumber, IsString, IsUUID, MaxLength, Min } from 'class-validator';

export class VehicleMeterChangeDto {
  @IsUUID() clientRequestId: string;
  @IsIn(['HOURS', 'KM']) meterType: 'HOURS' | 'KM';
  @IsIn(['REPLACEMENT', 'CORRECTION']) kind: 'REPLACEMENT' | 'CORRECTION';
  @IsNumber() @Min(0) oldReading: number;
  @IsNumber() @Min(0) newReading: number;
  @IsString() @MaxLength(40) effectiveAt: string;
}
