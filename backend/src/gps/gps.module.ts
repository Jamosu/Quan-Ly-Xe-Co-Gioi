import { GpsVehicleIconsService } from './gps-vehicle-icons.service';
import { Module } from '@nestjs/common';
import { GpsController } from './gps.controller';
import { GpsService } from './gps.service';
import { TracksolidClient } from './tracksolid.client';
import { GpsMapSettingsService } from './gps-map-settings.service';
import { AlertsModule } from '../alerts/alerts.module';
import { GpsGeofenceSpeedService } from './gps-geofence-speed.service';
import { OperationalRealtimeModule } from '../operational-realtime/operational-realtime.module';
import { GpsAddressService } from './gps-address.service';
import { GpsTrackHistoryService } from './gps-track-history.service';

import { GpsOverlayService } from './gps-overlay.service';

@Module({ exports: [GpsService], imports: [AlertsModule, OperationalRealtimeModule], controllers: [GpsController], providers: [GpsOverlayService, GpsService, TracksolidClient, GpsMapSettingsService, GpsVehicleIconsService, GpsGeofenceSpeedService, GpsAddressService, GpsTrackHistoryService] })
export class GpsModule {}
