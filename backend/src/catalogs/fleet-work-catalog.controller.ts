import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { isUnitDispatch } from '../common/utils/application-access';
import { PrismaService } from '../prisma/prisma.service';
import { permits, PermissionAction } from '../permissions/permission-catalog';
import { CatalogsService } from './catalogs.service';
import { DispatchCatalogDto, RenameWorkUnitDto, WorkUnitDto } from './dto/dispatch-catalog.dto';

@Controller('catalogs/work')
export class FleetWorkCatalogController {
  constructor(private readonly catalogs: CatalogsService, private readonly db: PrismaService) {}

  private authorize(actor: OperationalActor, action: PermissionAction) {
    if (isUnitDispatch(actor)) throw new ForbiddenException('Danh mục này được quản trị tại phần mềm Xe cơ giới.');
    if (actor.permissionGroupId) {
      if (actor.role === Role.FARM_MANAGER && actor.permissionGroup?.isActive && (permits(actor.permissionGroup.permissions, 'menuCatalogJobs', action) || permits(actor.permissionGroup.permissions, 'catalogs', action) && action !== 'delete')) return;
      throw new ForbiddenException('Chưa được cấp thao tác danh mục.');
    }
    if (actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Chưa được cấp quyền quản trị danh mục.');
  }

  @Get()
  async list() {
    const data = await this.catalogs.dispatchCatalogs();
    return { groups: data.groups, jobs: data.jobs.filter(row => (row.metadataJson as { usage?: string } | null)?.usage === 'WORK'), units: await this.catalogs.workUnitCatalogs() };
  }

  private async assertWork(id: string) {
    const row = await this.db.catalogItem.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy công việc.');
    if (row.type !== 'DISPATCH_JOB_GROUP' && (row.type !== 'DISPATCH_JOB_ITEM' || (row.metadataJson as { usage?: string } | null)?.usage !== 'WORK')) {
      throw new BadRequestException('Không sửa mục nghỉ/ngừng hoặc báo cáo từ danh mục công việc sản xuất.');
    }
  }

  @Post()
  create(@Body() dto: DispatchCatalogDto, @CurrentUser() actor: OperationalActor) {
    this.authorize(actor, 'create');
    if (dto.usage && dto.usage !== 'WORK') throw new BadRequestException('Chỉ quản lý công việc sản xuất.');
    return this.catalogs.saveDispatchCatalog({ ...dto, usage: 'WORK' }, actor);
  }

  @Put('units')
  renameUnit(@Body() dto: RenameWorkUnitDto, @CurrentUser() actor: OperationalActor) {
    this.authorize(actor, 'edit');
    return this.catalogs.changeWorkUnit(dto.unit, dto.targetUnit, actor);
  }

  @Post('units')
  createUnit(@Body() dto: WorkUnitDto, @CurrentUser() actor: OperationalActor) {
    this.authorize(actor, 'create');
    return this.catalogs.createWorkUnit(dto.unit, actor);
  }

  @Delete('units')
  removeUnit(@Body() dto: WorkUnitDto, @CurrentUser() actor: OperationalActor) {
    this.authorize(actor, 'delete');
    return this.catalogs.changeWorkUnit(dto.unit, null, actor);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: DispatchCatalogDto, @CurrentUser() actor: OperationalActor) {
    this.authorize(actor, 'edit');
    if (dto.usage && dto.usage !== 'WORK') throw new BadRequestException('Chỉ quản lý công việc sản xuất.');
    await this.assertWork(id);
    return this.catalogs.saveDispatchCatalog({ ...dto, usage: 'WORK' }, actor, id);
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @CurrentUser() actor: OperationalActor) {
    this.authorize(actor, 'delete');
    await this.assertWork(id);
    return this.catalogs.removeDispatchCatalog(id);
  }
}
