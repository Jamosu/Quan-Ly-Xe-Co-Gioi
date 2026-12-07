import { Body, Controller, ForbiddenException, Get, Param, Post, Put, Delete } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '@prisma/client';
import { isUnitDispatch } from '../common/utils/application-access';
import { OperationalActor } from '../common/utils/operational-access';
import { CatalogsService } from './catalogs.service';
import { DispatchCatalogDto } from './dto/dispatch-catalog.dto';

@Controller('catalogs/dispatch')
export class DispatchCatalogController {
  constructor(private readonly service: CatalogsService) {}
  @Get()
  list() { return this.service.dispatchCatalogs(); }
  @Post() @Roles(Role.SUPER_ADMIN)
  create(@Body() dto: DispatchCatalogDto, @CurrentUser() actor: OperationalActor) {
    this.admin(actor); return this.service.saveDispatchCatalog(dto, actor);
  }
  @Put(':id') @Roles(Role.SUPER_ADMIN)
  update(@Param('id') id: string, @Body() dto: DispatchCatalogDto, @CurrentUser() actor: OperationalActor) {
    this.admin(actor); return this.service.saveDispatchCatalog(dto, actor, id);
  }
  @Delete(':id') @Roles(Role.SUPER_ADMIN)
  remove(@Param('id') id: string, @CurrentUser() actor: OperationalActor) {
    this.admin(actor); return this.service.removeDispatchCatalog(id);
  }
  private admin(actor: OperationalActor) {
    if (!isUnitDispatch(actor) || actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Chỉ Admin Điều phối được quản trị danh mục công việc.');
  }
}
