import { GpsModule } from '../gps/gps.module';
import { BadRequestException, Body, Controller, Get, Module, Param, ParseIntPipe, Patch, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors, ValidationPipe } from '@nestjs/common';
import { unlink } from 'fs/promises';
import { createHash } from 'crypto';
import { downloadDriveFile } from '../common/utils/drive-file';
import { documentUrl, driveDocumentUrl } from '../common/utils/document-url';
import { privateDocumentPath, storePlanDocument } from './plan-extraction';
import { FileInterceptor } from '@nestjs/platform-express';
import { createReadStream } from 'fs';
import type { Response } from 'express';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { DayReportDto, FleetSourceFilterDto, MeterChangeDto, OperationFilterDto, OperationalReportFilterDto, VehicleMonthFilterDto, OperationTransitionDto, ReportWindowDto, ReviewPlanDto, StandardDto } from './fleet-operations.dto';
import { TechnicalStandardsService } from './technical-standards.service';
import { DiaryControlsService } from './diary-controls.service';
import { withPlanCode } from '../common/utils/fleet-record-code';
import { WorkPlansService } from './work-plans.service';
import { planTemplateName, workPlanTemplate } from './work-plan-template';
import { OperationalInsightsService } from './operational-insights.service';
import { WorkExceptionsService } from './work-exceptions.service';
import { ExceptionFilterDto, SaveExceptionConfigDto } from './work-exceptions.dto';
import { DiaryComplianceService } from './diary-compliance.service';
import { ContactDto, ComplianceRemindDto, RevokeContactDto } from './diary-compliance.dto';

@Controller('technical-standards')
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER)
export class TechnicalStandardsController {
  constructor(private readonly service: TechnicalStandardsService) {}
  @Get('context') context(@CurrentUser() actor: OperationalActor) { return this.service.context(actor); }
  @Get() list(@CurrentUser() actor: OperationalActor) { return this.service.list(actor); }
  @Post() create(@Body() dto: StandardDto, @CurrentUser() actor: OperationalActor) { return this.service.save(dto, actor); }
  @Put(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: StandardDto, @CurrentUser() actor: OperationalActor) { return this.service.save(dto, actor, id); }
  @Post(':id/review') review(@Param('id', ParseIntPipe) id: number, @Body() dto: OperationTransitionDto, @CurrentUser() actor: OperationalActor) { return this.service.transition(id, dto, actor); }
  @Post(':id/document') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024, files: 1 } }))
  attach(@Param('id', ParseIntPipe) id: number, @Body('expectedVersion') version: string, @UploadedFile() file: Express.Multer.File, @CurrentUser() actor: OperationalActor) { return this.service.attach(id, Number(version), file, actor); }
  @Get(':id/document') async document(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor, @Res({ passthrough: true }) response: Response) {
    const file = await this.service.document(id, actor);
    response.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(createReadStream(file.path));
  }
}
@Controller('daily-reports')
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER, Role.FUEL_STOREKEEPER, Role.DRIVER)
export class DiaryControlsController {
  constructor(private readonly service: DiaryControlsService) {}
  @Get('activity/context') context(@Query() query: OperationFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.context(query, actor); }
  @Get('activity/:id/history') history(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.dayHistory(id, actor); }
  @Get('windows/list') windows(@Query() query: OperationFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.windows(query, actor); }
  @Post('windows') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER)
  open(@Body() dto: ReportWindowDto, @CurrentUser() actor: OperationalActor) { return this.service.openWindow(dto, actor); }
  @Post('windows/:id/revoke') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER)
  revoke(@Param('id', ParseIntPipe) id: number, @Body() dto: OperationTransitionDto, @CurrentUser() actor: OperationalActor) { return this.service.revokeWindow(id, dto.reason, actor); }
  @Get('meters/list') meters(@Query() query: OperationFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.meters(query, actor); }
  @Post('meters') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024, files: 1 } }))
  async change(@Body('data') data: unknown, @Body('documentUrl') link: string | undefined, @Body('expectedUpdatedAt') expectedUpdatedAt: string, @UploadedFile() file: Express.Multer.File, @CurrentUser() actor: OperationalActor) {
    let parsed: unknown; try { parsed = typeof data === 'string' ? JSON.parse(data) : data; } catch { throw new BadRequestException('Ghi nhận đồng hồ tại hồ sơ Xe/MMTB, kèm nguyên nhân và minh chứng.'); }
    const dto = await new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }).transform(parsed, { type: 'body', metatype: MeterChangeDto });
    if (link !== undefined && typeof link !== 'string') throw new BadRequestException('Đường dẫn minh chứng không hợp lệ.');
    if (file && link?.trim()) throw new BadRequestException('Chọn file hoặc đường dẫn minh chứng.');
    const document = link?.trim() ? { url: (actor.application === 'FLEET' ? driveDocumentUrl : documentUrl)(link), name: 'Biên bản trực tuyến', key: undefined } : await storePlanDocument(file);
    try { return await this.service.changeMeter(dto, actor, { ...document, ...(file ? { sha256: createHash('sha256').update(file.buffer).digest('hex') } : {}), reason: dto.reason, expectedUpdatedAt }); }
    catch (error) { if (document.key) await unlink(privateDocumentPath(document.key)).catch(() => {}); throw error; }
  }
  @Get('meters/:id/document') async meterDocument(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor, @Res({ passthrough: true }) response: Response) {
    const file = await this.service.meterDocument(id, actor);
    response.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(createReadStream(file.path));
  }
  @Post('activity') save(@Body() dto: DayReportDto, @CurrentUser() actor: OperationalActor) { return this.service.saveDay(dto, actor); }
  @Put('activity/:id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: DayReportDto, @CurrentUser() actor: OperationalActor) { return this.service.saveDay(dto, actor, id); }
  @Post('activity/:id/transition') transition(@Param('id', ParseIntPipe) id: number, @Body() dto: OperationTransitionDto, @CurrentUser() actor: OperationalActor) { return this.service.transitionDay(id, dto, actor); }
}
@Controller('fleet-work-plans')
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER, Role.FUEL_STOREKEEPER)
export class WorkPlansController {
  constructor(private readonly service: WorkPlansService) {}
  @Get('context') context(@CurrentUser() actor: OperationalActor) { return this.service.context(actor); }
  @Get('template') async template() {
    return new StreamableFile(await workPlanTemplate(), {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${planTemplateName}"`,
    });
  }
  @Post('preview') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024, files: 1 } }))
  preview(@UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() actor: OperationalActor) { return this.service.preview(file, actor); }
  @Get() list(@Query() query: OperationFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.list(query, actor).then(rows => rows.map(withPlanCode)); }
  @Post() @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024, files: 1 } }))
  upload(@Body() body: { clientRequestId: string; title: string; managementUnitId: string; sourceUrl?: string; mode?: string; itemsJson?: string }, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() actor: OperationalActor) { return this.service.upload(body, file, actor).then(withPlanCode); }
  @Get(':id') detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.detail(id, actor).then(withPlanCode); }
  @Get(':id/source') async source(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor, @Res({ passthrough: true }) response: Response) {
    const file = await this.service.source(id, actor);
    if (file.url) return new StreamableFile(Buffer.from(file.url), { type: 'text/uri-list; charset=utf-8' });
    response.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(createReadStream(file.path!));
  }
  @Put(':id/items') saveItems(@Param('id', ParseIntPipe) id: number, @Body() dto: ReviewPlanDto, @CurrentUser() actor: OperationalActor) { return this.service.saveItems(id, dto, actor).then(withPlanCode); }
  @Put(':id/send') send(@Param('id', ParseIntPipe) id: number, @Body() dto: ReviewPlanDto, @CurrentUser() actor: OperationalActor) { return this.service.saveItems(id, dto, actor, true).then(withPlanCode); }
  @Put(':id/review') review(@Param('id', ParseIntPipe) id: number, @Body() dto: ReviewPlanDto, @CurrentUser() actor: OperationalActor) { return this.service.review(id, dto, actor).then(withPlanCode); }
  @Post('batches/:id/acceptance') acceptance(@Param('id', ParseIntPipe) id: number, @Body() dto: OperationTransitionDto, @CurrentUser() actor: OperationalActor) { return this.service.acceptance(id, dto, actor); }
}
@Controller('fleet-insights')
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER, Role.FUEL_STOREKEEPER)
export class OperationalInsightsController {
  constructor(private readonly service: OperationalInsightsService, private readonly compliance: DiaryComplianceService) {}
  @Get() summary(@Query() query: OperationFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.summary(query, actor); }
  @Get('reports') report(@Query() query: OperationalReportFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.reportByCode(query, actor); }
  @Get('reports/export') exportReport(@Query() query: OperationalReportFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.reportByCode(query, actor, 'export'); }
  @Get('dashboard') dashboard(@Query() query: OperationFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.dashboard(query, actor); }
  @Get('vehicle-month') vehicleMonth(@Query() query: VehicleMonthFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.vehicleMonth(query, actor, false); }
  @Get('vehicle-month/export') vehicleMonthExport(@Query() query: VehicleMonthFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.vehicleMonth(query, actor, false, true); }
  @Get('vehicle-fuel-month') fuelMonth(@Query() query: VehicleMonthFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.vehicleMonth(query, actor, true); }
  @Get('vehicle-fuel-month/export') fuelMonthExport(@Query() query: VehicleMonthFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.vehicleMonth(query, actor, true, true); }
  @Get('vehicle-day') vehicleDay(@Query() query: OperationFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.vehicleDay(query, actor); }
  @Get('contacts') contacts(@Query() query: OperationFilterDto, @CurrentUser() actor: OperationalActor) { return this.compliance.context(actor, query.managementUnitId); }
  @Post('contacts') assign(@Body() dto: ContactDto, @CurrentUser() actor: OperationalActor) { return this.compliance.assign(dto, actor); }
  @Post('contacts/:id/revoke') revokeContact(@Param('id', ParseIntPipe) id: number, @Body() dto: RevokeContactDto, @CurrentUser() actor: OperationalActor) { return this.compliance.revoke(id, dto.reason, actor); }
  @Get('reminders') reminders(@CurrentUser() actor: OperationalActor) { return this.compliance.personalReminders(actor); }
  @Patch('reminders/:id/read') markReminderRead(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.compliance.markPersonalReminderRead(id, actor); }
  @Post('remind') remind(@Body() dto: ComplianceRemindDto, @CurrentUser() actor: OperationalActor) { return this.compliance.remind(dto, actor); }
  @Get('sources') sources(@Query() query: FleetSourceFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.sources(query, actor); }
}
@Controller('fleet-exceptions')
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER, Role.FUEL_STOREKEEPER)
export class WorkExceptionsController {
  constructor(private readonly service: WorkExceptionsService) {}
  @Get('context') context(@CurrentUser() actor: OperationalActor) { return this.service.context(actor); }
  @Put('settings') settings(@Body() dto: SaveExceptionConfigDto, @CurrentUser() actor: OperationalActor) { return this.service.saveConfig(dto, actor); }
  @Get('fuel-month') fuelMonth(@Query() query: ExceptionFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.fuelMonth(query, actor); }
  @Get('fuel-history/:assetKey') fuelHistory(@Param('assetKey') assetKey: string, @Query() query: ExceptionFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.fuelHistory(assetKey, query, actor); }
  @Get() list(@Query() query: ExceptionFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.list(query, actor); }
  @Post('reconcile') reconcile(@Body() query: ExceptionFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.reconcile(query, actor); }
  @Get(':id') detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.detail(id, actor); }
}
@Controller('fleet-drive')
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER)
export class FleetDriveController {
  @Post('file')
  async read(@Body('link') link: unknown, @Body('kind') kind: unknown, @Res({ passthrough: true }) response: Response) {
    if (kind !== 'excel' && kind !== 'icon') throw new BadRequestException('Định dạng tài liệu không hợp lệ.');
    const file = await downloadDriveFile(link, kind);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Drive-File-Type', file.mimetype);
    return new StreamableFile(file.buffer, {
      type: 'application/octet-stream',
      disposition: "attachment; filename*=UTF-8''" + encodeURIComponent(file.originalname),
    });
  }
}

@Module({ imports: [GpsModule], controllers: [FleetDriveController, TechnicalStandardsController, DiaryControlsController, WorkPlansController, OperationalInsightsController, WorkExceptionsController], providers: [DiaryComplianceService, WorkExceptionsService, TechnicalStandardsService, DiaryControlsService, WorkPlansService, OperationalInsightsService], exports: [WorkExceptionsService, TechnicalStandardsService, DiaryControlsService, OperationalInsightsService] })
export class FleetOperationsModule {}
