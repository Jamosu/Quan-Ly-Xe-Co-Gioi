import { FleetBorrowingsController } from './fleet-borrowings.controller';
import { AllocationWorkflowController } from './allocation-workflow.controller';
import { AllocationWorkflowService } from './allocation-workflow.service';
import { FleetBorrowingsService } from './fleet-borrowings.service';
import { Module } from '@nestjs/common';
import { FleetOperationsModule } from '../fleet-operations/fleet-operations.module';
import { VehiclesController } from './vehicles.controller';
import { VehiclesService } from './vehicles.service';
import { VehicleTypesController } from './vehicle-types.controller';
import { VehicleTypesService } from './vehicle-types.service';
import { AvailabilityModule } from '../availability/availability.module';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { FleetTransfersController } from './fleet-transfers.controller';
import { FleetTransfersService } from './fleet-transfers.service';
import { EnterpriseFleetHistoryController } from './enterprise-fleet-history.controller';
import { EnterpriseFleetHistoryService } from './enterprise-fleet-history.service';

@Module({
  imports: [AvailabilityModule, MaintenanceModule, FleetOperationsModule],
  controllers: [AllocationWorkflowController, FleetBorrowingsController, VehiclesController, VehicleTypesController, FleetTransfersController, EnterpriseFleetHistoryController],
  providers: [AllocationWorkflowService, FleetBorrowingsService, VehiclesService, VehicleTypesService, FleetTransfersService, EnterpriseFleetHistoryService],
  exports: [VehiclesService, VehicleTypesService, AllocationWorkflowService],
})
export class VehiclesModule {}
