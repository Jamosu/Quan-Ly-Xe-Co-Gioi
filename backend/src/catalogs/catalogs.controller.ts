import {
  Controller, Patch, ParseIntPipe,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Res,
  StreamableFile,
  ForbiddenException,
} from '@nestjs/common';
import type { Response } from 'express';
import { assertCatalogApplication } from '../common/utils/application-access';
import { CatalogsService } from './catalogs.service';
import { CatalogType, Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { CatalogWrite } from '../common/guards/catalog-write.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { OperationalActor } from '../common/utils/operational-access';
import { assertEmployeeDirectoryAdmin } from './employee-hrm.service';
import { HRM_SETTING_PREFIXES } from './employee-hrm-source';

function assertGeneralCatalogWrite(...keys: unknown[]) {
  if (keys.some(key => typeof key === 'string' && Object.values(HRM_SETTING_PREFIXES).some(prefix => key.trim().toUpperCase().startsWith(prefix)))) {
    throw new ForbiddenException('Thay đổi phạm vi đồng bộ tại Danh mục nhân sự.');
  }
}

@Controller('catalogs')
export class CatalogsController {
  constructor(private readonly catalogsService: CatalogsService) {}

  @Post('unit-drivers/records')
  @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  addUnitDriver(@Body() data: Record<string, unknown>, @CurrentUser() actor: OperationalActor) {
    return this.catalogsService.changeDriver(actor, 'create', data);
  }

  @Patch('unit-drivers/:id')
  @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  editUnitDriver(@Param('id', ParseIntPipe) id: number, @Body() data: Record<string, unknown>, @CurrentUser() actor: OperationalActor) {
    return this.catalogsService.changeDriver(actor, 'edit', data, id);
  }

  @Delete('unit-drivers/:id')
  @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  removeUnitDriver(@Param('id', ParseIntPipe) id: number, @Body() data: Record<string, unknown>, @CurrentUser() actor: OperationalActor) {
    return this.catalogsService.changeDriver(actor, 'delete', data, id);
  }

  // --------------------------------------------------------------------------
  // Catalog Items
  // --------------------------------------------------------------------------
  @Get()
  async findAll(
    @Query('type') type?: CatalogType,
    @Query('search') search?: string,
    @Query('parentCode') parentCode?: string,
    @CurrentUser() actor?: OperationalActor,
    @Query('structure') structure?: string,
  ) {
    return this.catalogsService.findAll(type, search, parentCode, actor, structure);
  }

  @Get('reference-documents/:key')
  referenceDocument(@Param('key') key: string, @Res({ passthrough: true }) response: Response) {
    const document = this.catalogsService.getReferenceDocument(key);
    response.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${document.filename}"`, 'Cache-Control': 'no-store' });
    return new StreamableFile(document.stream);
  }

  @Get('templates/:type')
  async downloadTemplate(
    @Param('type') type: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const template = this.catalogsService.getTemplate(type);
    response.set({
      'Content-Type': template.contentType,
      'Content-Disposition': `attachment; filename="${template.filename}"`,
      'Content-Length': template.size.toString(),
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(template.stream);
  }

  @Get('item/:id')
  async findOne(@Param('id') id: string, @CurrentUser() actor: OperationalActor) {
    return this.catalogsService.findOne(id, actor);
  }

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  @CatalogWrite('edit', { allowPermissionGroup: true })
  async create(@Body() body: any, @CurrentUser() actor: any) {
    assertGeneralCatalogWrite(body.id, body.code);
    assertCatalogApplication(actor, body.type);
    if (body.type === CatalogType.DEPARTMENT) assertEmployeeDirectoryAdmin(actor);
    await this.catalogsService.assertDelegatedWrite(actor, body);
    return this.catalogsService.create({ ...body, createdUser: actor.username, updatedUser: actor.username }, undefined, actor);
  }

  @Put(':id')
  @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  @CatalogWrite('edit', { allowPermissionGroup: true })
  async update(@Param('id') id: string, @Body() body: any, @CurrentUser() actor: any) {
    assertGeneralCatalogWrite(id, body.id, body.code);
    const { type } = await this.catalogsService.findOne(id);
    assertCatalogApplication(actor, type);
    if (body.type) assertCatalogApplication(actor, body.type);
    if (type === CatalogType.DEPARTMENT || body.type === CatalogType.DEPARTMENT) assertEmployeeDirectoryAdmin(actor);
    await this.catalogsService.assertDelegatedWrite(actor, body, id);
    return this.catalogsService.update(id, { ...body, updatedUser: actor.username }, actor);
  }

  @Post(':id/deactivate')
  @CatalogWrite('deactivate', { allowPermissionGroup: true })
  async deactivate(@Param('id') id: string, @CurrentUser() actor: any) {
    assertGeneralCatalogWrite(id);
    const { type } = await this.catalogsService.findOne(id);
    assertCatalogApplication(actor, type);
    if (type === CatalogType.DEPARTMENT) assertEmployeeDirectoryAdmin(actor);
    await this.catalogsService.assertDelegatedWrite(actor, {}, id);
    return this.catalogsService.deactivate(id, actor.username);
  }

  @Delete(':id')
  @Roles(Role.SUPER_ADMIN)
  @CatalogWrite('delete')
  async delete(@Param('id') id: string, @CurrentUser() actor: any) {
    assertGeneralCatalogWrite(id);
    assertCatalogApplication(actor, (await this.catalogsService.findOne(id)).type);
    await this.catalogsService.assertDelegatedWrite(actor, {}, id, true);
    return this.catalogsService.delete(id);
  }

  @Post('bulk-sync')
  @Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
  @CatalogWrite('edit', { allowPermissionGroup: true })
  async bulkSync(@Body() body: { type: CatalogType; items: any[] }, @CurrentUser() actor: any) {
    assertCatalogApplication(actor, body.type);
    if (body.type === CatalogType.DEPARTMENT) assertEmployeeDirectoryAdmin(actor);
    for (const item of body.items || []) {
      assertGeneralCatalogWrite(item.id, item.code);
      await this.catalogsService.assertDelegatedWrite(actor, { ...item, type: body.type });
    }
    return this.catalogsService.bulkSync(body.type, body.items?.map((item) => ({ ...item, updatedUser: actor.username, createdUser: actor.username })), actor);
  }

  // --------------------------------------------------------------------------
  // Companies
  // --------------------------------------------------------------------------
  @Get('companies/list')
  async findAllCompanies() {
    return this.catalogsService.findAllCompanies();
  }

  @Post('companies')
  @Roles(Role.SUPER_ADMIN)
  @CatalogWrite()
  async createCompany(@Body() body: any) {
    return this.catalogsService.createCompany(body);
  }

  @Put('companies/:id')
  @Roles(Role.SUPER_ADMIN)
  @CatalogWrite()
  async updateCompany(@Param('id') id: string, @Body() body: any) {
    return this.catalogsService.updateCompany(Number(id), body);
  }

  @Delete('companies/:id')
  @Roles(Role.SUPER_ADMIN)
  @CatalogWrite('delete')
  async deleteCompany(@Param('id') id: string) {
    return this.catalogsService.deleteCompany(Number(id));
  }

  @Post('companies/bulk-sync')
  @Roles(Role.SUPER_ADMIN)
  @CatalogWrite()
  async bulkSyncCompanies(@Body() body: { items: any[] }) {
    return this.catalogsService.bulkSyncCompanies(body.items);
  }

  // --------------------------------------------------------------------------
  // Employees
  // --------------------------------------------------------------------------
  @Get('employees/list')
  async findAllEmployees(@CurrentUser() actor: OperationalActor) {
    return this.catalogsService.findAllEmployees(actor);
  }

  @Post('employees')
  @Roles(Role.SUPER_ADMIN)
  async createEmployee(@Body() body: any, @CurrentUser() actor: OperationalActor) {
    assertEmployeeDirectoryAdmin(actor, 'create');
    return this.catalogsService.createEmployee(body, actor);
  }

  @Put('employees/:id')
  @Roles(Role.SUPER_ADMIN)
  async updateEmployee(@Param('id') id: string, @Body() body: any, @CurrentUser() actor: OperationalActor) {
    assertEmployeeDirectoryAdmin(actor, 'edit');
    return this.catalogsService.updateEmployee(Number(id), body, actor);
  }

  @Delete('employees/:id')
  @Roles(Role.SUPER_ADMIN)
  @CatalogWrite('delete')
  async deleteEmployee(@Param('id') id: string, @CurrentUser() actor: OperationalActor) {
    assertEmployeeDirectoryAdmin(actor, 'delete');
    if (actor.role !== Role.SUPER_ADMIN) await this.catalogsService.assertEmployeeScope(actor, Number(id));
    return this.catalogsService.deleteEmployee(Number(id), actor.id);
  }

  @Post('employees/bulk-sync')
  @Roles(Role.SUPER_ADMIN)
  @CatalogWrite()
  async bulkSyncEmployees(@Body() body: { items: any[] }, @CurrentUser() actor: OperationalActor) {
    assertEmployeeDirectoryAdmin(actor);
    return this.catalogsService.bulkSyncEmployees(body.items);
  }

  // --------------------------------------------------------------------------
  // Personnel / Partners
  // --------------------------------------------------------------------------
  @Get('personnel/list')
  async findAllPersonnel() {
    return this.catalogsService.findAllPersonnel();
  }

  @Post('personnel')
  @Roles(Role.SUPER_ADMIN)
  @CatalogWrite()
  async createPersonnel(@Body() body: any) {
    return this.catalogsService.createPersonnel(body);
  }

  @Put('personnel/:id')
  @Roles(Role.SUPER_ADMIN)
  @CatalogWrite()
  async updatePersonnel(@Param('id') id: string, @Body() body: any) {
    return this.catalogsService.updatePersonnel(Number(id), body);
  }

  @Delete('personnel/:id')
  @Roles(Role.SUPER_ADMIN)
  @CatalogWrite('delete')
  async deletePersonnel(@Param('id') id: string) {
    return this.catalogsService.deletePersonnel(Number(id));
  }

  @Post('personnel/bulk-sync')
  @Roles(Role.SUPER_ADMIN)
  @CatalogWrite()
  async bulkSyncPersonnel(@Body() body: { items: any[] }) {
    return this.catalogsService.bulkSyncPersonnel(body.items);
  }
}
