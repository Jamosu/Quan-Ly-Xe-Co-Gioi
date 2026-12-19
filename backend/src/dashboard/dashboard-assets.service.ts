import { ForbiddenException, Injectable } from '@nestjs/common';
import { Application, Prisma, Role, Unit } from '@prisma/client';
import { withDailyVehicleWork } from '../common/utils/daily-vehicle-work';
import { fleetLocalDay } from '../common/utils/fleet-record-code';
import { headerViewScope } from '../common/utils/header-view-scope';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { OperationalActor } from '../common/utils/operational-access';
import { rentalOwnership } from '../common/utils/rental';
import { workSupplementalKey } from '../fleet-work/fleet-work-assets';
import { workDayWindow } from '../fleet-work/fleet-work-schedule';
import { entryComplexes } from '../permissions/entry-scope';
import { permits, REPAIR_STAFF_GROUP } from '../permissions/permission-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { receivedLoanProfileScope } from '../vehicles/fleet-profile-history-access';

@Injectable()
export class DashboardAssetsService {
  constructor(private readonly db: PrismaService) {}

  private async scopes(actor: OperationalActor): Promise<{
    vehicles: Prisma.VehicleWhereInput;
    implements: Prisma.AgriculturalImplementWhereInput;
  }> {
    if (actor.permissionGroup && !actor.permissionGroup.isActive) {
      return { vehicles: { id: { in: [] } }, implements: { id: { in: [] } } };
    }
    if (actor.role === Role.DRIVER) {
      const now = new Date();
      const { start, end } = workDayWindow(fleetLocalDay(now));
      const work = actor.employeeRecordId ? await this.db.fleetWorkAssignment.findMany({
        where: { driverEmployeeId: actor.employeeRecordId,
          schedules: { some: { active: true, reportable: true, startAt: { lt: end }, endAt: { gt: start } } },
        },
        select: { vehicleId: true, implementId: true, snapshotJson: true },
      }) : [];
      const vehicleIds = new Set<number>();
      const implementIds = new Set<number>();
      for (const task of work) {
        if (task.vehicleId) vehicleIds.add(task.vehicleId);
        if (task.implementId) implementIds.add(task.implementId);
        const supplemental = /^(VEHICLE|IMPLEMENT):([1-9]\d{0,9})$/.exec(workSupplementalKey(task.snapshotJson) || '');
        if (supplemental && Number(supplemental[2]) <= 2147483647) {
          (supplemental[1] === 'VEHICLE' ? vehicleIds : implementIds).add(Number(supplemental[2]));
        }
      }
      const vehicles: Prisma.VehicleWhereInput = { OR: [
        { defaultDriverId: actor.id }, { secondaryDriverId: actor.id }, { assignedUsers: { some: { id: actor.id } } },
        { driverAssignments: { some: { driverId: actor.id, status: 'ACTIVE', effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] } } },
        { id: { in: [...vehicleIds] } },
      ] };
      return { vehicles, implements: { OR: [{ currentVehicle: { is: vehicles } }, { id: { in: [...implementIds] } }] } };
    }

    if (actor.permissionGroup?.code === REPAIR_STAFF_GROUP) {
      const complexes = (await entryComplexes(this.db, actor)).filter(code => code === actor.unit && code !== Unit.TOAN_KLH);
      return { vehicles: { complexCode: { in: complexes } }, implements: { unit: { in: complexes } } };
    }
    // Use the same assigned units, authorized unallocated pool and received loans as fleet profile reads.
    // A browser's view filter is applied separately by Prisma and cannot enlarge this scope.
    const ids = await scopedManagementUnitIds(this.db, actor);
    if (ids === null) return { vehicles: {}, implements: {} };
    const complexes = actor.permissionGroup?.isActive ? await entryComplexes(this.db, actor) : [];
    const assigned = { managementUnitId: { in: ids } };
    const received = receivedLoanProfileScope(actor, ids);
    return {
      vehicles: { OR: [assigned, { managementUnitId: null, complexCode: { in: complexes } }, ...received] },
      implements: { OR: [assigned, { managementUnitId: null, unit: { in: complexes } }, ...received] },
    };
  }

  async getAssets(actor: OperationalActor) {
    if (actor.application !== Application.FLEET) throw new ForbiddenException('Dashboard dành cho tài khoản Fleet.');
    const where = await headerViewScope.exit(() => this.scopes(actor));
    const vehicleType = { select: { code: true, name: true, assetGroup: true } } as const;
    const managementUnit = { select: { id: true, name: true } } as const;
    const group = actor.permissionGroup;
    const showDriverAlerts = actor.role === Role.DRIVER && group?.isActive
      && permits(group.permissions, 'alerts', 'view') && permits(group.permissions, 'menuAlertsOpen', 'view');
    const [vehicles, equipment, driverAlerts] = await Promise.all([
      this.db.vehicle.findMany({ where: where.vehicles, orderBy: { id: 'asc' }, select: {
        id: true, code: true, name: true, plate: true, category: true, assetGroup: true, complexCode: true,
        assignedUnitCode: true, managementUnitId: true, managementUnit, vehicleType, status: true,
        currentLocationName: true, allocationDate: true, conditionStatus: true, inspectionExpiryDate: true,
        gpsImei: true, catalogAttributes: true, rentalState: true, contractStatus: true,
      } }),
      this.db.agriculturalImplement.findMany({ where: where.implements, orderBy: { id: 'asc' }, select: {
        id: true, code: true, name: true, category: true, assetGroup: true, sourceGroup: true, unit: true,
        assignedUnitCode: true, managementUnitId: true, managementUnit, vehicleType, status: true,
        gatheringLocation: true, currentVehicleId: true, catalogAttributes: true,
      } }),
      showDriverAlerts ? this.db.alertEvent.findMany({
        where: { driverId: actor.id, status: { in: ['OPEN', 'IN_PROGRESS'] } },
        select: { id: true, title: true, message: true, occurredAt: true },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      }) : undefined,
    ]);
    const withWorkStatus = await headerViewScope.exit(() => withDailyVehicleWork(this.db, vehicles));
    return {
      ...(driverAlerts && { driverAlerts }),
      vehicles: withWorkStatus.map(({ gpsImei, catalogAttributes, rentalState, contractStatus, ...asset }) => ({
        ...asset, hasGps: !!gpsImei?.trim(), catalogAttributes: { ownership: rentalOwnership(catalogAttributes) },
      })),
      implements: equipment.map(({ catalogAttributes, ...asset }) => ({ ...asset, catalogAttributes: { ownership: rentalOwnership(catalogAttributes) } })),
    };
  }
}
