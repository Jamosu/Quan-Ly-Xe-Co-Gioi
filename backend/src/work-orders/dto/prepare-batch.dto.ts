import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID, ValidateNested } from 'class-validator';
import { PrepareWorkOrderDto } from './prepare-work-order.dto';

export class BatchWorkOrderRowDto extends PrepareWorkOrderDto {
  @IsUUID() clientRequestId: string;
}
export class PrepareBatchDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50)
  @ValidateNested({ each: true }) @Type(() => BatchWorkOrderRowDto)
  rows: BatchWorkOrderRowDto[];
}
