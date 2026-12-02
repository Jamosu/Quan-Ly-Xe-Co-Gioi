import { IntersectionType } from '@nestjs/swagger';
import { CreateImplementDto } from './create-implement.dto';
import { InitialFleetUnitDto } from '../../common/dto/initial-fleet-unit.dto';
export class ImportImplementDto extends IntersectionType(CreateImplementDto,InitialFleetUnitDto) {}
