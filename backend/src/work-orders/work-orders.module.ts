import { DispatchSheetImportController } from './dispatch-sheet-import.controller';
import { DispatchSheetImportService } from './dispatch-sheet-import.service';
import { CatalogsModule } from '../catalogs/catalogs.module';
import { UnitDispatchController } from './unit-dispatch.controller';
import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module';
import { WorkOrdersController } from './work-orders.controller';
import { WorkOrdersService } from './work-orders.service';
import { MaintenanceModule } from '../maintenance/maintenance.module';

@Module({
  imports: [AvailabilityModule, MaintenanceModule, CatalogsModule],
  controllers: [DispatchSheetImportController, WorkOrdersController, UnitDispatchController],
  providers: [DispatchSheetImportService, WorkOrdersService],
  exports: [DispatchSheetImportService, WorkOrdersService],
})
export class WorkOrdersModule {}
