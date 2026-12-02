import { Body, Controller, Get, Header, Module, Param, ParseIntPipe, Patch, Post, UploadedFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { FleetUploadPayload, fleetUploadLimits, downloadFleetDocument } from '../vehicles/fleet-documents';
import { CloseFieldInspectionDto, FieldInspectionDto, ImportFieldInspectionDto } from './field-inspection.dto';
import { inspectionExcelFileSize } from './field-inspection-excel';
import { FieldInspectionsService } from './field-inspections.service';

@Controller('field-inspections')
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
export class FieldInspectionsController {
  constructor(private readonly service: FieldInspectionsService) {}
  @Get() list(@CurrentUser() actor: OperationalActor) { return this.service.list(actor); }
  @Get('context') context(@CurrentUser() actor: OperationalActor) { return this.service.context(actor); }
  @Get(':id') detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.detail(id, actor); }
  @Post('import/preview')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: inspectionExcelFileSize, fields: 1 } }), FleetUploadPayload)
  previewImport(@UploadedFile() file: Express.Multer.File, @Body() dto: ImportFieldInspectionDto, @CurrentUser() actor: OperationalActor) { return this.service.importExcel(file, dto, actor, true); }
  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: inspectionExcelFileSize, fields: 1 } }), FleetUploadPayload)
  importExcel(@UploadedFile() file: Express.Multer.File, @Body() dto: ImportFieldInspectionDto, @CurrentUser() actor: OperationalActor) { return this.service.importExcel(file, dto, actor, false); }
  @Post()
  @UseInterceptors(FilesInterceptor('file', fleetUploadLimits.files, { limits: fleetUploadLimits }), FleetUploadPayload)
  create(@Body() dto: FieldInspectionDto, @CurrentUser() actor: OperationalActor, @UploadedFiles() files?: Express.Multer.File[]) { return this.service.save(null, dto, actor, files); }
  @Patch(':id')
  @UseInterceptors(FilesInterceptor('file', fleetUploadLimits.files, { limits: fleetUploadLimits }), FleetUploadPayload)
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: FieldInspectionDto, @CurrentUser() actor: OperationalActor, @UploadedFiles() files?: Express.Multer.File[]) { return this.service.save(id, dto, actor, files); }
  @Post(':id/close') close(@Param('id', ParseIntPipe) id: number, @Body() dto: CloseFieldInspectionDto, @CurrentUser() actor: OperationalActor) { return this.service.close(id, dto, actor); }
  @Get(':id/documents/:documentId') @Header('Cache-Control', 'private, no-store')
  async document(@Param('id', ParseIntPipe) id: number, @Param('documentId', ParseIntPipe) documentId: number, @CurrentUser() actor: OperationalActor) { return downloadFleetDocument(await this.service.document(id, documentId, actor)); }
}

@Module({ controllers: [FieldInspectionsController], providers: [FieldInspectionsService] })
export class FieldInspectionsModule {}
