import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CatalogWrite } from '../common/guards/catalog-write.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertCatalogApplication } from '../common/utils/application-access';
import { OrganizationImportDto } from './dto/organization-import.dto';
import { OrganizationImportService } from './organization-import.service';

@Controller('catalogs/organization')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.FARM_MANAGER)
@CatalogWrite('edit', { allowPermissionGroup: true })
export class OrganizationImportController {
  constructor(private readonly service: OrganizationImportService) {}
  @Post('preview')
  preview(@Body() dto: OrganizationImportDto, @CurrentUser() actor) {
    assertCatalogApplication(actor, 'COMPLEX');
    return this.service.preview(dto, actor);
  }
  @Post('apply')
  apply(@Body() dto: OrganizationImportDto, @CurrentUser() actor) {
    assertCatalogApplication(actor, 'COMPLEX');
    return this.service.apply(dto, actor);
  }
}
