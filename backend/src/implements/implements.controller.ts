import { assetStatusInput } from '../vehicles/asset-status';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ExcelImportInterceptor } from '../common/utils/excel-import';
import 'multer';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { AttachImplementDto } from './dto/attach-implement.dto';
import { CreateImplementDto } from './dto/create-implement.dto';
import { ImportImplementDto } from './dto/import-implement.dto';
import { DetachImplementDto } from './dto/detach-implement.dto';
import { ImplementFilterDto } from './dto/implement-filter.dto';
import { UpdateImplementDto } from './dto/update-implement.dto';
import { ImplementsService } from './implements.service';
import { OperationalActor } from '../common/utils/operational-access';
import { CatalogWrite } from '../common/guards/catalog-write.guard';
import { PauseRentalDto, RenewRentalDto } from '../common/dto/rental.dto';
import { ArchiveVehicleDto } from '../vehicles/dto/archive-vehicle.dto';

@ApiTags('Agricultural Implements - Quản Lý 142 Nông Cụ Phụ Trợ')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('implements')
export class ImplementsController {
  constructor(private readonly implementsService: ImplementsService) {}

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  @ApiOperation({ summary: 'Khai báo nông cụ mới (Dàn cày, Dàn bừa, Dàn rải phân...)' })
  async create(@Body() dto: CreateImplementDto, @CurrentUser() actor: OperationalActor) {
    return this.implementsService.create(dto, actor);
  }

  @Post('import')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  @UseInterceptors(ExcelImportInterceptor())
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Import thiết bị từ file Excel — tự động map NHOM_TB → usageMode (Nông cụ/Công trình/Vận hành)' })
  @ApiResponse({ status: 200, description: 'Số dòng created/updated/skipped và danh sách lỗi.' })
  async importWorkbook(
    @UploadedFile() file: Express.Multer.File,
    @Query('unit') unit?: string,
  ) {
    if (!file?.buffer?.length) throw new BadRequestException('Chọn tệp Excel có dữ liệu.');
    return this.implementsService.importFromWorkbook(file.buffer, unit);
  }

  @Post('import-row')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  importRow(@Body() dto: ImportImplementDto, @CurrentUser() actor: OperationalActor) {
    const {initialUnitId,initialUnitDate,receiptSource,...profile}=dto;
    return this.implementsService.create(profile, actor, {initialUnitId,initialUnitDate,receiptSource});
  }

  @Get()
  @ApiOperation({ summary: 'Danh mục 694 nông cụ & thiết bị đính kèm (Lọc theo chủng loại, trạng thái, độ mòn)' })
  async findAll(@Query() filter: ImplementFilterDto, @CurrentUser() actor: OperationalActor) {
    return this.implementsService.findAll(filter, actor);
  }

  @Get('statistics')
  @ApiOperation({ summary: 'Thống kê tổng quan nông cụ (Đang gắn, Tồn kho, Cần mài/thay chảo)' })
  async getStatistics(@Query() filter: ImplementFilterDto, @CurrentUser() actor: OperationalActor) {
    return this.implementsService.getStatistics(filter, actor);
  }

  @Get('filter-options')
  @ApiOperation({ summary: 'Danh mục bộ lọc chuẩn cho thiết bị và nông cụ' })
  async getFilterOptions(@Query() filter: ImplementFilterDto, @CurrentUser() actor: OperationalActor) {
    return this.implementsService.getFilterOptions(filter, actor);
  }

  @Get(':id/compatible-vehicles')
  @ApiOperation({ summary: 'Danh sách xe đúng chủng loại có thể nhận thiết bị' })
  async compatibleVehicles(@Param('id', ParseIntPipe) id: number, @Query('unit') unit: string | undefined, @CurrentUser() actor: OperationalActor) {
    return this.implementsService.compatibleVehicles(id, unit, actor);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Xem chi tiết nông cụ và lịch sử tháo/lắp vào máy kéo' })
  async findOne(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) {
    return this.implementsService.findOne(id, actor, true);
  }

  @Get(':id/repair-history')
  @ApiOperation({ summary: 'Tra cứu lịch sử sửa chữa MMTB, gồm phiếu cũ và hồ sơ xưởng, chỉ đọc' })
  repairHistory(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: OperationalActor) {
    return this.implementsService.repairHistory(id, actor);
  }

  @Patch(':id/status')
  @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  changeStatus(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>, @CurrentUser() actor: OperationalActor) {
    const { status, statusChangeReason } = assetStatusInput(body);
    return this.implementsService.update(id, { status }, actor, statusChangeReason);
  }

  @Patch(':id')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  @ApiOperation({ summary: 'Cập nhật thông tin nông cụ' })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateImplementDto,
    @CurrentUser() actor: OperationalActor,
  ) {
    return this.implementsService.update(id, dto, actor);
  }

  @Post(':id/attach')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  @ApiOperation({ summary: 'Gắn nông cụ vào máy kéo (Ghi nhận độ mòn startWearMm)' })
  async attachToVehicle(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AttachImplementDto,
    @CurrentUser() actor: OperationalActor,
  ) {
    return this.implementsService.attachToVehicle(id, dto, actor);
  }

  @Patch(':id/rental/renew')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  @ApiOperation({ summary: 'Gia hạn hoặc tiếp tục kỳ thuê thiết bị' })
  renewRental(@Param('id', ParseIntPipe) id: number, @Body() dto: RenewRentalDto, @CurrentUser() actor: OperationalActor) {
    return this.implementsService.renewRental(id, dto, actor);
  }

  @Patch(':id/rental/pause')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  @ApiOperation({ summary: 'Tạm dừng thuê thiết bị' })
  pauseRental(@Param('id', ParseIntPipe) id: number, @Body() dto: PauseRentalDto, @CurrentUser() actor: OperationalActor) {
    return this.implementsService.pauseRental(id, dto, actor);
  }

  @Post(':id/detach')
  @Roles(Role.SUPER_ADMIN, Role.DISPATCHER, Role.FARM_MANAGER)
  @ApiOperation({ summary: 'Tháo nông cụ về kho (Ghi nhận độ mòn endWearMm & đánh giá hao mòn)' })
  async detachFromVehicle(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DetachImplementDto,
    @CurrentUser() actor: OperationalActor,
  ) {
    return this.implementsService.detachFromVehicle(id, dto, actor);
  }

  @Delete(':id')
  @CatalogWrite('delete', { allowPermissionGroup: true })
  @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  @ApiOperation({ summary: 'Loại biên MMTB và lưu lịch sử hồ sơ' })
  async archive(@Param('id', ParseIntPipe) id: number, @Body() dto: ArchiveVehicleDto, @CurrentUser() actor: OperationalActor) {
    return this.implementsService.archive(id, dto.reason, actor);
  }
}
