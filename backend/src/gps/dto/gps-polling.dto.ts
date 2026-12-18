import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, Max, Min, ValidateIf } from 'class-validator';
import { DEFAULT_HISTORY_DAYS, DEFAULT_HISTORY_REDUCTION, MAX_HISTORY_DAYS, MAX_HISTORY_REDUCTION } from '../gps-track-history.service';

export const GPS_POLL_INTERVALS = [30, 45, 60, 120];

export class GpsPollingDto {
  @ApiPropertyOptional({ enum: GPS_POLL_INTERVALS, default: 60 })
  @ValidateIf((dto, value) => value !== undefined || dto.historyFullResolutionDays === undefined && dto.historyReductionPercent === undefined)
  @IsInt()
  @IsIn(GPS_POLL_INTERVALS)
  intervalSeconds?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: MAX_HISTORY_DAYS, default: DEFAULT_HISTORY_DAYS })
  @ValidateIf((_dto, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_HISTORY_DAYS)
  historyFullResolutionDays?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: MAX_HISTORY_REDUCTION, default: DEFAULT_HISTORY_REDUCTION })
  @ValidateIf((_dto, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_HISTORY_REDUCTION)
  historyReductionPercent?: number;
}
