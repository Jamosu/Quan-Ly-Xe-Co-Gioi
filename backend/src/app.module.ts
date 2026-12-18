import { backendApplication } from './common/utils/backend-application';
import { Module } from '@nestjs/common';
import { PermissionGroupsModule } from './permissions/permission-groups.controller';
import { FleetPermissionGuard } from './permissions/permission.guard';
import { AuditModule } from './audit/audit.module';
import { ApplicationGuard } from './common/guards/application.guard';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { CatalogsModule } from './catalogs/catalogs.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DispatchOrdersModule } from './dispatch-orders/dispatch-orders.module';
import { DriverKpiModule } from './driver-kpi/driver-kpi.module';
import { ImplementsModule } from './implements/implements.module';
import { InternalFeedModule } from './internal-feed/internal-feed.module';
import { MaintenanceModule } from './maintenance/maintenance.module';
import { OperationConfirmationsModule } from './operation-confirmations/operation-confirmations.module';
import { MobileDriverModule } from './mobile-driver/mobile-driver.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProductionPlansModule } from './production-plans/production-plans.module';
import { RepairsModule } from './repairs/repairs.module';
import { TransportModule } from './transport/transport.module';
import { UsersModule } from './users/users.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { AvailabilityModule } from './availability/availability.module';
import { WorkOrdersModule } from './work-orders/work-orders.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { VehicleDriverAssignmentsModule } from './vehicle-driver-assignments/vehicle-driver-assignments.module';
import { AlertsModule } from './alerts/alerts.module';
import { OperationalLocationsModule } from './operational-locations/operational-locations.module';
import { DriverManagementModule } from './driver-management/driver-management.module';
import { WorkshopModule } from './workshop/workshop.module';
import { OperationalRealtimeModule } from './operational-realtime/operational-realtime.module';
import { GpsModule } from './gps/gps.module';
import { DailyReportsModule } from './daily-reports/daily-reports.module';
import { FleetWorkModule } from './fleet-work/fleet-work.module';
import { FieldInspectionsModule } from './field-inspections/field-inspections.controller';
import { ExplanationsModule } from './exception-explanations/explanations.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '.env.example'],
    }),
    PrismaModule,
    PermissionGroupsModule,
    AuditModule,
    AuthModule,
    UsersModule,
    VehiclesModule,
    ImplementsModule,
    MaintenanceModule,
    DashboardModule,
    CatalogsModule,
    AvailabilityModule,
    AlertsModule,
    OperationalLocationsModule,
    DriverManagementModule,
    WorkshopModule,
    OperationalRealtimeModule,
    GpsModule,
    ...(backendApplication() !== 'UNIT_DISPATCH' ? [DailyReportsModule, FleetWorkModule, FieldInspectionsModule, ExplanationsModule] : []),
    ...(backendApplication() === 'UNIT_DISPATCH' ? [ProductionPlansModule, DispatchOrdersModule, TransportModule, InternalFeedModule, OperationConfirmationsModule, DriverKpiModule, MobileDriverModule, WorkOrdersModule, VehicleDriverAssignmentsModule, RepairsModule] : []),
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: ApplicationGuard },
    { provide: APP_GUARD, useClass: FleetPermissionGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
