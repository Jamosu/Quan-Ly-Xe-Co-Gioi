import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
export class DispatchImportRowDto {
  @IsInt() @Min(1) rowNumber: number;
  @IsArray() @ArrayMinSize(20) @ArrayMaxSize(25) values: Array<string | number | null>;
  @IsOptional() @IsArray() @ArrayMaxSize(23) sourceValues?: Array<string | number | null>;
}
export class DispatchSheetImportDto {
  @IsString() @MaxLength(255) fileName: string;
  @IsString() @MaxLength(100) sheetName: string;
  @IsInt() @Min(1) managementUnitId: number;
  @IsOptional() @IsIn(['STANDARD20', 'BCN23']) sourceFormat?: 'STANDARD20' | 'BCN23';
  @IsOptional() @IsArray() @ArrayMaxSize(10000) @IsInt({ each: true }) confirmedDuplicateRows?: number[];
  @IsIn(['HOURS', 'KM']) meterType: 'HOURS' | 'KM';
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10000) @ValidateNested({ each: true }) @Type(() => DispatchImportRowDto) rows: DispatchImportRowDto[];
}
