import { Module } from '@nestjs/common';
import { DriverManagementController } from './driver-management.controller';
import { DriverManagementService } from './driver-management.service';
import { CatalogsModule } from '../catalogs/catalogs.module';

@Module({
  imports: [CatalogsModule],
  controllers: [DriverManagementController],
  providers: [DriverManagementService],
  exports: [DriverManagementService],
})
export class DriverManagementModule {}
