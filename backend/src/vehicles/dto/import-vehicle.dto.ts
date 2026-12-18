import { IntersectionType } from '@nestjs/swagger';
import { CreateVehicleDto } from './create-vehicle.dto';
import { InitialFleetUnitDto } from '../../common/dto/initial-fleet-unit.dto';
export class ImportVehicleDto extends IntersectionType(CreateVehicleDto,InitialFleetUnitDto) {}
