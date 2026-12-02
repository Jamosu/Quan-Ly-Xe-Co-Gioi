import { complexCodePattern } from '../../common/utils/active-complex';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { DispatchSheetStartDto } from './dispatch-sheet.dto';
import { Matches,
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { WorkAssignmentMode, WorkOrderCategory, WorkPriority } from '@prisma/client';

export enum WorkOrderPreparationAction {
  SAVE_DRAFT = 'SAVE_DRAFT',
  ISSUE = 'ISSUE',
}

export class PrepareWorkOrderDto {
  @IsOptional() @ValidateNested() @Type(() => DispatchSheetStartDto) sheet?: DispatchSheetStartDto;
  @IsOptional() @IsUUID() clientRequestId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() jobGroupId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() catalogJobId?: string;
  jobGroupName?: string;
  @ApiProperty({ description: 'ID xí nghiệp/khu vực quản lý' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  managementUnitId: number;

  @ApiProperty({ enum: WorkOrderCategory })
  @IsEnum(WorkOrderCategory)
  category: WorkOrderCategory;

  @ApiProperty({ description: 'Mã Khu liên hợp hiện hành' })
  @Matches(complexCodePattern)
  unit: string;

  @ApiProperty() @IsString() @IsNotEmpty() complexCode: string;
  @ApiPropertyOptional() @IsOptional() @IsString() complexName?: string;
  @ApiProperty() @IsString() @IsNotEmpty() enterpriseCode: string;
  @ApiPropertyOptional() @IsOptional() @IsString() enterpriseName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() farmCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() farmName?: string;

  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() workLocationId?: number;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(191) workLocationText: string;
  @ApiPropertyOptional() @IsOptional() @IsString() workLocationNotes?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(-90) @Max(90) workLat?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(-180) @Max(180) workLng?: number;

  @ApiPropertyOptional() @IsOptional() @IsString() jobCode?: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(191) jobName: string;
  @ApiProperty() @IsString() @IsNotEmpty() jobDescription: string;
  @ApiProperty({ type: String, format: 'date-time' }) @Type(() => Date) @IsDate() plannedStartAt: Date;
  @ApiProperty({ type: String, format: 'date-time' }) @Type(() => Date) @IsDate() plannedEndAt: Date;
  @ApiPropertyOptional({ type: String, format: 'date-time' }) @IsOptional() @Type(() => Date) @IsDate() expectedCompletedAt?: Date;
  @ApiPropertyOptional({ default: 480 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) workDurationMinutes?: number;
  @ApiPropertyOptional({ default: 0 }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) breakDurationMinutes?: number;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(191) shift: string;
  @ApiPropertyOptional({ enum: WorkPriority, default: WorkPriority.NORMAL }) @IsOptional() @IsEnum(WorkPriority) priority?: WorkPriority;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) targetQuantity?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(191) targetUnit?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() requestedVehicleTypeId?: number;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) requestedVehicleCount?: number;
  @ApiPropertyOptional() @IsOptional() @IsObject() categoryDetails?: Record<string, unknown>;
  @ApiPropertyOptional() @IsOptional() @IsString() notes?: string;

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(191) origin: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() originLocationId?: number;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(191) destination: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() destinationLocationId?: number;

  @ApiProperty({ enum: WorkAssignmentMode })
  @IsEnum(WorkAssignmentMode)
  assignmentMode: WorkAssignmentMode;

  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() vehicleId?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() driverId?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() implementId?: number;

  @ApiProperty({ enum: WorkOrderPreparationAction })
  @IsEnum(WorkOrderPreparationAction)
  action: WorkOrderPreparationAction;
}
