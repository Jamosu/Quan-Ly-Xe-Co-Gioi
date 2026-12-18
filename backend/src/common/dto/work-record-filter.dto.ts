import { IsOptional, IsString, MaxLength } from 'class-validator';

export class WorkRecordFilterDto {
  @IsOptional() @IsString() @MaxLength(191) planCode?: string;
  @IsOptional() @IsString() @MaxLength(191) workCode?: string;
  @IsOptional() @IsString() @MaxLength(191) workTitle?: string;
  @IsOptional() @IsString() @MaxLength(191) asset?: string;
  @IsOptional() @IsString() @MaxLength(191) driver?: string;
  @IsOptional() @IsString() @MaxLength(191) leader?: string;
}
