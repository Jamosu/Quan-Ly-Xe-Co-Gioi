import { Body, Controller, Get, Header, Param, ParseIntPipe, Patch, Post, Query, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { OperationalActor } from '../common/utils/operational-access';
import { AdvanceFleetBorrowingDto, BorrowingRepeatCheckDto, CreateFleetBorrowingDto, FleetBorrowingFilterDto } from './dto/fleet-borrowing.dto';
import { FleetBorrowingsService } from './fleet-borrowings.service';
import { AddFleetDocumentDto } from './dto/fleet-transfer.dto';
import { downloadFleetDocument, fleetUploadLimits, FleetUploadPayload } from './fleet-documents';

@ApiTags('Fleet borrowings - Mượn và cho mượn Xe/MMTB')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER)
@Controller('fleet-borrowings')
export class FleetBorrowingsController {
  constructor(private readonly service: FleetBorrowingsService) {}
  @Get('context')
  context(@CurrentUser() actor: OperationalActor, @Query('complexCode') complexCode?: string, @Query('workshopActivity') workshopActivity?: string) {
    return this.service.context(actor, complexCode, workshopActivity === 'true');
  }
  @Get('reminders') reminders(@CurrentUser() actor: OperationalActor, @Query('complexCode') complexCode?: string) { return this.service.reminders(actor, complexCode); }
  @Get() list(@Query() filter: FleetBorrowingFilterDto, @CurrentUser() actor: OperationalActor) { return this.service.list(filter, actor); }
  @Get(':id') detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) { return this.service.detail(id, actor); }
  @Post('repeat-check') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  repeatCheck(@Body() dto: BorrowingRepeatCheckDto, @CurrentUser() actor: OperationalActor) { return this.service.repeatCheck(dto, actor); }
  @Post() @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  @UseInterceptors(FilesInterceptor('file', fleetUploadLimits.files, { limits: fleetUploadLimits }), FleetUploadPayload)
  create(@Body() dto: CreateFleetBorrowingDto, @CurrentUser() actor: OperationalActor, @UploadedFiles() files?: Express.Multer.File[]) { return this.service.create(dto, actor, files); }
  @Get(':id/documents/:documentId')
  @Header('Cache-Control', 'private, no-store')
  async document(@Param('id', ParseIntPipe) id: number, @Param('documentId', ParseIntPipe) documentId: number, @CurrentUser() actor: OperationalActor) {
    return downloadFleetDocument(await this.service.document(id, documentId, actor));
  }
  @Post(':id/documents') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  @UseInterceptors(FilesInterceptor('file', fleetUploadLimits.files, { limits: fleetUploadLimits }), FleetUploadPayload)
  addDocument(@Param('id', ParseIntPipe) id: number, @Body() dto: AddFleetDocumentDto, @CurrentUser() actor: OperationalActor, @UploadedFiles() files?: Express.Multer.File[]) {
    return this.service.addDocument(id, files, dto.note, actor, dto.documentUrls);
  }
  @Patch(':id') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER) advance(@Param('id', ParseIntPipe) id: number, @Body() dto: AdvanceFleetBorrowingDto, @CurrentUser() actor: OperationalActor) { return this.service.advance(id, dto, actor); }
}
