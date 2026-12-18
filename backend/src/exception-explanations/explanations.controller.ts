import { Body, Controller, Get, Header, Module, Param, ParseIntPipe, Patch, Post, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { downloadFleetDocument, FleetUploadPayload, fleetUploadLimits } from '../vehicles/fleet-documents';
import { CreateExplanationDto, ExplanationFilterDto, ReviewExplanationDto, SaveExplanationDto, StartExplanationRecallDto } from './explanation.dto';
import { ExplanationsService } from './explanations.service';
import { VehiclesModule } from '../vehicles/vehicles.module';

@Controller('exception-explanations')
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
export class ExplanationsController {
  constructor(private readonly service: ExplanationsService) {}
  @Get() list(@Query() query: ExplanationFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.list(query, actor); }
  @Get('diary-preview')
  diaryPreview(@Query('managementUnitId', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) {
    return this.service.diaryPreview(id, actor);
  }
  @Get('reminders') reminders(@CurrentUser() actor: OperationalActor) { return this.service.reminders(actor); }
  @Get('reminders/:id') reminderDetails(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.reminderDetails(id, actor); }
  @Patch('reminders/:id/read') readReminder(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.markReminderRead(id, actor); }
  @Post() create(@Body() dto: CreateExplanationDto, @CurrentUser() actor: OperationalActor) { return this.service.create(dto, actor); }
  @Get(':id') detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.detail(id, actor); }
  @Patch(':id/draft')
  @UseInterceptors(FilesInterceptor('file', fleetUploadLimits.files, { limits: fleetUploadLimits }), FleetUploadPayload)
  draft(@Param('id', ParseIntPipe) id: number, @Body() dto: SaveExplanationDto, @UploadedFiles() files: Express.Multer.File[], @CurrentUser() actor: OperationalActor) { return this.service.save(id, dto, actor, false, files); }
  @Post(':id/submit')
  @UseInterceptors(FilesInterceptor('file', fleetUploadLimits.files, { limits: fleetUploadLimits }), FleetUploadPayload)
  submit(@Param('id', ParseIntPipe) id: number, @Body() dto: SaveExplanationDto, @UploadedFiles() files: Express.Multer.File[], @CurrentUser() actor: OperationalActor) { return this.service.save(id, dto, actor, true, files); }
  @Post(':id/review') review(@Param('id', ParseIntPipe) id: number, @Body() dto: ReviewExplanationDto, @CurrentUser() actor: OperationalActor) { return this.service.review(id, dto, actor); }
  @Post(':id/recall') recall(@Param('id', ParseIntPipe) id: number, @Body() dto: StartExplanationRecallDto, @CurrentUser() actor: OperationalActor) { return this.service.startRecall(id, dto, actor); }
  @Get(':id/documents/:documentId') @Header('Cache-Control', 'private, no-store')
  async document(@Param('id', ParseIntPipe) id: number, @Param('documentId', ParseIntPipe) documentId: number, @CurrentUser() actor: OperationalActor) { return downloadFleetDocument(await this.service.document(id, documentId, actor)); }
}
@Module({ imports: [VehiclesModule], controllers: [ExplanationsController], providers: [ExplanationsService] })
export class ExplanationsModule {}
