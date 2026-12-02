import { Body, Controller, Get, Header, Param, ParseIntPipe, Patch, Post, Query, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { OperationalActor } from '../common/utils/operational-access';
import { AddFleetDocumentDto, AdvanceFleetTransferDto, CorrectFleetHandoverDateDto, CreateFleetTransferBatchDto, CreateFleetTransferDto, FleetTransferFilterDto } from './dto/fleet-transfer.dto';
import { downloadFleetDocument, fleetUploadLimits, FleetUploadPayload } from './fleet-documents';
import { FleetTransfersService } from './fleet-transfers.service';

@ApiTags('Fleet transfers - Phân bổ & Điều chuyển')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
@Controller('fleet-transfers')
export class FleetTransfersController {
  constructor(private readonly service: FleetTransfersService) {}
  @Get() @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER)
  list(@Query() filter: FleetTransferFilterDto, @CurrentUser() actor:OperationalActor) { return this.service.list(filter,actor); }
  @Get(':id/documents/:documentId') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER)
  @Header('Cache-Control', 'private, no-store')
  async document(@Param('id', ParseIntPipe) id: number, @Param('documentId', ParseIntPipe) documentId: number, @CurrentUser() actor: OperationalActor) {
    return downloadFleetDocument(await this.service.document(id, documentId, actor));
  }
  @Post() create(@Body() dto: CreateFleetTransferDto, @CurrentUser() actor: OperationalActor) { return this.service.create(dto, actor); }
  @Post('batch') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  @UseInterceptors(FilesInterceptor('file', fleetUploadLimits.files, { limits: fleetUploadLimits }), FleetUploadPayload)
  createBatch(@Body() dto: CreateFleetTransferBatchDto, @CurrentUser() actor: OperationalActor, @UploadedFiles() files?: Express.Multer.File[]) {
    return this.service.createBatch(dto, actor, files);
  }
  @Post(':id/documents')
  @UseInterceptors(FilesInterceptor('file', fleetUploadLimits.files, { limits: fleetUploadLimits }), FleetUploadPayload)
  addDocument(@Param('id', ParseIntPipe) id: number, @Body() dto: AddFleetDocumentDto, @CurrentUser() actor: OperationalActor, @UploadedFiles() files?: Express.Multer.File[]) {
    return this.service.addDocument(id, files, dto.note, actor, dto.documentUrls);
  }
  @Patch(':id') @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  advance(@Param('id', ParseIntPipe) id: number, @Body() dto: AdvanceFleetTransferDto, @CurrentUser() actor: OperationalActor) { return this.service.advance(id, dto, actor); }
  @Patch(':id/handover-date') correctDate(@Param('id', ParseIntPipe) id: number, @Body() dto: CorrectFleetHandoverDateDto, @CurrentUser() actor: OperationalActor) { return this.service.correctHandoverDate(id, dto, actor); }
  @Patch('vehicles/:id/allocation-date') correctImportedDate(@Param('id', ParseIntPipe) id: number, @Body() dto: CorrectFleetHandoverDateDto, @CurrentUser() actor: OperationalActor) { return this.service.correctAllocationDate(id, dto, actor); }
}
