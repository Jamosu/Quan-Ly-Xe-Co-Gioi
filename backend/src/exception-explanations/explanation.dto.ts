import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { PaginationDto } from '../common/dto/pagination.dto';

export class ExplanationFilterDto extends PaginationDto {
  @IsOptional() @IsIn(['WAITING', 'SUBMITTED', 'SUPPLEMENT', 'WAITING_RECALL', 'CLOSED']) status?: string;
  @IsOptional() @IsString() @MaxLength(60) complexCode?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) managementUnitId?: number;
  @IsOptional() @IsIn(['asc', 'desc']) direction?: 'asc' | 'desc';
  @IsOptional() @IsIn(['UC19', 'UC20']) source?: 'UC19' | 'UC20';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) sourceId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 10;
}
export class CreateExplanationDto {
  @IsOptional() @IsArray() @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) diaryAlertIds?: number[];
  @IsIn(['UC19', 'UC20']) source: 'UC19' | 'UC20';
  @IsInt() @Min(1) sourceId: number;
  @IsString() @MaxLength(4000) requestText: string;
  @IsOptional() @IsDateString() dueAt?: string;
}
export class ExplanationVersionDto {
  @IsInt() @Min(0) expectedVersion: number;
}
export class SaveExplanationDto extends ExplanationVersionDto {
  @IsString() @MaxLength(4000) cause: string;
  @IsString() @MaxLength(4000) result: string;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(5) @IsInt({ each: true }) @Min(1, { each: true }) documentIds?: number[];
  @IsOptional() @IsArray() @ArrayMaxSize(5) @IsString({ each: true }) @MaxLength(2000, { each: true }) documentUrls?: string[];
  @IsOptional() @IsString() @MaxLength(191) providedBy?: string;
  @IsOptional() @IsString() @MaxLength(2000) proxyReason?: string;
}
export class ReviewExplanationDto extends ExplanationVersionDto {
  @IsIn(['SUPPLEMENT', 'CLOSED', 'CONTINUE', 'RECALL', 'PERSONNEL']) decision: 'SUPPLEMENT' | 'CLOSED' | 'CONTINUE' | 'RECALL' | 'PERSONNEL';
  @IsString() @MaxLength(4000) note: string;
  @IsOptional() @IsBoolean() closeInspection?: boolean;
  @IsOptional() @IsString() @MaxLength(191) documentRef?: string;
  @IsOptional() @IsString() @MaxLength(2000) documentUrl?: string;
}

export class StartExplanationRecallDto extends ExplanationVersionDto {
  @IsInt() @Min(1) destinationDepotId: number;
}
