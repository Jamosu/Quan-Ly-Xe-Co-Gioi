import { DriverPushService, DriverPushController } from './driver-push.service';
import { Body, Controller, Get, Module, Param, ParseIntPipe, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { AcknowledgeFleetWorkDto, AcknowledgeFleetWorkOnBehalfDto, AssignmentExcelExportDto, DriverWorkDayDto, PlanAssignmentImportDto, PlanAssignmentPreviewDto, FleetWorkFilterDto, SaveFleetWorkDto, SaveFleetWorkDayDto, SaveFleetWorkBatchDto, FleetWorkBatchFilterDto, CloseFleetWorkBatchDto, RescheduleFleetWorkDto, OutsideWorkExcelDto, OutsideWorkTemplateDto } from './fleet-work.dto';
import { outsideWorkTemplateName } from '../fleet-operations/work-plan-template';
import { FleetWorkImportService } from './fleet-work-import.service';
import { FleetWorkService } from './fleet-work.service';
import { FleetWorkBatchesService } from './fleet-work-batches.service';

@Controller('fleet-work')
@ApiTags('Giao công việc')
@ApiBearerAuth()
@Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.FUEL_STOREKEEPER)
export class FleetWorkController {
  constructor(private readonly service: FleetWorkService, private readonly batches: FleetWorkBatchesService, private readonly excel: FleetWorkImportService) {}
  @Get('mine') @Roles(Role.DRIVER)
  mine(@Query() query: DriverWorkDayDto, @CurrentUser() actor: OperationalActor) { return this.service.mine(query.date, actor); }
  @Post(':id/acknowledge') @Roles(Role.DRIVER)
  acknowledge(@Param('id', ParseIntPipe) id: number, @Body() dto: AcknowledgeFleetWorkDto, @CurrentUser() actor: OperationalActor) { return this.service.acknowledge(id, dto, actor); }
  @Post(':id/acknowledge-on-behalf') @Roles(Role.FARM_MANAGER)
  acknowledgeOnBehalf(@Param('id', ParseIntPipe) id: number, @Body() dto: AcknowledgeFleetWorkOnBehalfDto, @CurrentUser() actor: OperationalActor) { return this.service.acknowledgeOnBehalf(id, dto, actor); }
  @Get('batches') batchList(@Query() query: FleetWorkBatchFilterDto, @CurrentUser() actor: OperationalActor) { return this.batches.list(query, actor); }
  @Post('batches/assignment-excel') async assignmentExcel(@Body() dto: AssignmentExcelExportDto, @CurrentUser() actor: OperationalActor, @Res({ passthrough: true }) res: Response) {
    const bytes = await this.batches.assignmentWorkbook(dto.batchIds, actor);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Giao_cong_viec_theo_dot.xlsx"');
    return new StreamableFile(bytes);
  }
  @Get('batches/:id') batchDetail(@Param('id', ParseIntPipe) id: number, @Query() query: FleetWorkBatchFilterDto, @CurrentUser() actor: OperationalActor) { return this.batches.detail(id, actor, query.date); }
  @Post('batches') batchCreate(@Body() dto: SaveFleetWorkBatchDto, @CurrentUser() actor: OperationalActor) { return this.batches.create(dto, actor); }
  @Put('batches/:id/close') batchClose(@Param('id', ParseIntPipe) id: number, @Body() dto: CloseFleetWorkBatchDto, @CurrentUser() actor: OperationalActor) { return this.batches.close(id, dto, actor); }
  @Post('plan-excel/preview') previewExcel(@Body() dto: PlanAssignmentPreviewDto, @CurrentUser() actor: OperationalActor) { return this.excel.process(dto, actor, true); }
  @Post('plan-excel') saveExcel(@Body() dto: PlanAssignmentImportDto, @CurrentUser() actor: OperationalActor) { return this.excel.process(dto, actor, false); }
  @Post('day') day(@Body() dto: SaveFleetWorkDayDto, @CurrentUser() actor: OperationalActor) { return this.service.saveDay(dto, actor); }
  @Post('outside-plan') outsidePlan(@Body() dto: SaveFleetWorkDayDto, @CurrentUser() actor: OperationalActor) { return this.service.saveOutsidePlan(dto, actor); }
  @Post('outside-plan/excel/preview') previewOutsideExcel(@Body() dto: OutsideWorkExcelDto, @CurrentUser() actor: OperationalActor) { return this.excel.outside(dto, actor, true); }
  @Post('outside-plan/excel') saveOutsideExcel(@Body() dto: OutsideWorkExcelDto, @CurrentUser() actor: OperationalActor) { return this.excel.outside(dto, actor, false); }
  @Get('outside-plan/template') async outsidePlanTemplate(@Query() dto: OutsideWorkTemplateDto, @CurrentUser() actor: OperationalActor) {
    const bytes = await this.batches.outsideWorkWorkbook(actor, dto.managementUnitId);
    return new StreamableFile(bytes, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${outsideWorkTemplateName}"`,
    });
  }
  @Post('reschedule') reschedule(@Body() dto: RescheduleFleetWorkDto, @CurrentUser() actor: OperationalActor) { return this.batches.reschedule(dto, actor); }
  @Get('pending') pending(@Query() query: FleetWorkFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.pending(query, actor); }
  @Get('context') context(@Query() query: FleetWorkFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.context(query, actor); }
  @Get('resources') resources(@Query() query: FleetWorkFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.resources(query, actor); }
  @Get('continuations') continuations(@Query() query: FleetWorkFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.continuations(query, actor); }
  @Get('report-export') reportExport(@Query() query: FleetWorkFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.reportExport(query, actor); }
  @Get() list(@Query() query: FleetWorkFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.list(query, actor); }
  @Get('plan/:id') plan(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.forPlan(id, actor); }
  @Get(':id') detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.detail(id, actor); }
  @Get(':id/history') history(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.history(id, actor); }
  @Post() create(@Body() dto: SaveFleetWorkDto, @CurrentUser() actor: OperationalActor) { return this.service.save(dto, actor); }
  @Put(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: SaveFleetWorkDto, @CurrentUser() actor: OperationalActor) { return this.service.save(dto, actor, id); }
}
@Module({ controllers: [DriverPushController, FleetWorkController], providers: [DriverPushService, FleetWorkService, FleetWorkBatchesService, FleetWorkImportService], exports: [FleetWorkService] })
export class FleetWorkModule {}
