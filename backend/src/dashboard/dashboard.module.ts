import { backendApplication } from '../common/utils/backend-application';
import { WorkOrdersModule } from '../work-orders/work-orders.module';
import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { DashboardAssetsService } from './dashboard-assets.service';
import { FleetReportService } from './fleet-report.service';
import { DispatchExportController } from './dispatch-export.controller';
import { DispatchExportService } from './dispatch-export.service';
import { DispatchSheetImportService } from '../work-orders/dispatch-sheet-import.service';
import { DispatchSheetReportController } from '../work-orders/dispatch-sheet-import.controller';

@Module({
  imports: backendApplication() === 'UNIT_DISPATCH' ? [WorkOrdersModule] : [],
  controllers: [DashboardController, DispatchExportController, ...(backendApplication() === 'UNIT_DISPATCH' ? [] : [DispatchSheetReportController])],
  providers: [DashboardService, DashboardAssetsService, FleetReportService, DispatchExportService, ...(backendApplication() === 'UNIT_DISPATCH' ? [] : [DispatchSheetImportService])],
  exports: [DashboardService],
})
export class DashboardModule {}
