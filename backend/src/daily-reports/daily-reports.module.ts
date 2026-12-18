import { Body, Controller, Get, Module, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { DailyReportsService } from './daily-reports.service';
import { FleetWorkModule } from '../fleet-work/fleet-work.module';
import { FleetOperationsModule } from '../fleet-operations/fleet-operations.module';
import { BulkDailyTransitionDto } from '../fleet-operations/fleet-operations.dto';
import { CorrectDailyReportDto, CreateUnplannedDiaryBatchDto, CreateUnplannedDiaryDto, DailyReopenBatchDto, DailyReopenSelectionDto, DailyReportFilterDto, DailyReportTransitionDto, SaveDailyReportDto, SaveDailyReportBatchDto, SaveScheduledDiaryBatchDto } from './daily-reports.dto';

@Controller('daily-reports')
@ApiTags('Daily Reports - Nhập báo cáo ngày')
@ApiBearerAuth()
@Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.WORKSHOP_MANAGER, Role.FUEL_STOREKEEPER)
export class DailyReportsController {
  constructor(private readonly service: DailyReportsService) {}
  @Get('assignments') assignments(@Query() query: DailyReportFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.assignments(query.date, actor); }
  @Get('scheduled-batch') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  scheduledBatch(@Query() query: DailyReportFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.scheduledBatch(query, actor); }
  @Get('assignments/:id/inputs') assignmentInputs(@Param('id', ParseIntPipe) id: number, @Query() query: DailyReportFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.assignmentInputs(id, query.date, actor); }
  @Get('context') context(@Query() query: DailyReportFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.context(query.managementUnitId, query.date, actor, query.includeLocationChoices === '1'); }
  @Get('pending-review') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  pendingReview(@CurrentUser() actor: OperationalActor) { return this.service.pendingReview(actor); }
  @Get('export') exportRows(@Query() query: DailyReportFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.exportRows(query, actor); }
  @Get('duplicates') duplicates(@Query() query: DailyReportFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.duplicates(query, actor); }
  @Get() list(@Query() query: DailyReportFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.list(query, actor); }
  @Get('plan/:id') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.FUEL_STOREKEEPER)
  book(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.forPlan(id, actor); }
  @Get('reopen-batch') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  previewReopen(@Query() query: DailyReopenSelectionDto, @CurrentUser() actor: OperationalActor) { return this.service.previewReopen(query.ids.split(',').map(Number), actor); }
  @Get('reopen-batch/filtered') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  previewFilteredReopen(@Query() query: DailyReportFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.previewFilteredReopen(query, actor); }
  @Get(':id') get(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.get(id, actor); }
  @Get(':id/history') history(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.history(id, actor); }
  @Post() @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.FUEL_STOREKEEPER)
  create(@Body() dto: SaveDailyReportDto, @CurrentUser() actor: OperationalActor) { return this.service.save(dto, actor); }
  @Post('unplanned') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  unplanned(@Body() dto: CreateUnplannedDiaryDto, @CurrentUser() actor: OperationalActor) { return this.service.createUnplanned(dto, actor); }
  @Post('unplanned/batch') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  unplannedBatch(@Body() dto: CreateUnplannedDiaryBatchDto, @CurrentUser() actor: OperationalActor) { return this.service.createUnplannedBatch(dto.items, actor); }
  @Post('batch') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.FUEL_STOREKEEPER)
  createBatch(@Body() dto: SaveDailyReportBatchDto, @CurrentUser() actor: OperationalActor) { return this.service.saveBatch(dto, actor); }
  @Post('scheduled-batch') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  createScheduledBatch(@Body() dto: SaveScheduledDiaryBatchDto, @CurrentUser() actor: OperationalActor) { return this.service.saveScheduledBatch(dto.rows, actor); }
  @Post('review-batch') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.FUEL_STOREKEEPER)
  reviewBatch(@Body() dto: BulkDailyTransitionDto, @CurrentUser() actor: OperationalActor) { return this.service.transitionBatch(dto, actor); }
  @Post('reopen-batch') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  reopenBatch(@Body() dto: DailyReopenBatchDto, @CurrentUser() actor: OperationalActor) { return this.service.reopenBatch(dto, actor); }
  @Put(':id') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.FUEL_STOREKEEPER)
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: SaveDailyReportDto, @CurrentUser() actor: OperationalActor) { return this.service.save(dto, actor, id); }
  @Put(':id/correction') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  correct(@Param('id', ParseIntPipe) id: number, @Body() dto: CorrectDailyReportDto, @CurrentUser() actor: OperationalActor) { return this.service.correct(id, dto, actor); }
  @Post(':id/reopen') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  reopen(@Param('id', ParseIntPipe) id: number, @Body() dto: DailyReportTransitionDto, @CurrentUser() actor: OperationalActor) { return this.service.reopen(id, dto, actor); }
  @Post(':id/submit') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.FUEL_STOREKEEPER)
  submit(@Param('id', ParseIntPipe) id: number, @Body() dto: DailyReportTransitionDto, @CurrentUser() actor: OperationalActor) { return this.service.transition(id, 'submit', dto, actor); }
  @Post(':id/confirm') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.FUEL_STOREKEEPER)
  confirm(@Param('id', ParseIntPipe) id: number, @Body() dto: DailyReportTransitionDto, @CurrentUser() actor: OperationalActor) { return this.service.transition(id, 'confirm', dto, actor); }
  @Post(':id/reject') @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER, Role.FUEL_STOREKEEPER)
  reject(@Param('id', ParseIntPipe) id: number, @Body() dto: DailyReportTransitionDto, @CurrentUser() actor: OperationalActor) { return this.service.transition(id, 'reject', dto, actor); }
}
@Module({ imports: [FleetOperationsModule, FleetWorkModule], controllers: [DailyReportsController], providers: [DailyReportsService] })
export class DailyReportsModule {}
