import { FleetWorkCatalogController } from './fleet-work-catalog.controller';
import { DispatchCatalogController } from './dispatch-catalog.controller';
import { Module } from '@nestjs/common';
import { CatalogsController } from './catalogs.controller';
import { CatalogsService } from './catalogs.service';
import { PrismaModule } from '../prisma/prisma.module';
import { OrganizationImportController } from './organization-import.controller';
import { OrganizationImportService } from './organization-import.service';
import { MechanicalPersonnelRoleController } from './mechanical-personnel-role.controller';

@Module({
  imports: [PrismaModule],
  controllers: [OrganizationImportController, FleetWorkCatalogController, DispatchCatalogController, CatalogsController, MechanicalPersonnelRoleController],
  providers: [CatalogsService, OrganizationImportService],
  exports: [CatalogsService],
})
export class CatalogsModule {}
