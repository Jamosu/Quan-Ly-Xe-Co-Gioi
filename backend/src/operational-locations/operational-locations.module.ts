import { Module } from '@nestjs/common';
import { WorkLocationProposalsController } from './work-location-proposals.controller';
import { OperationalLocationsController } from './operational-locations.controller';
import { OperationalLocationsService } from './operational-locations.service';

@Module({
  controllers: [OperationalLocationsController, WorkLocationProposalsController],
  providers: [OperationalLocationsService],
  exports: [OperationalLocationsService],
})
export class OperationalLocationsModule {}
