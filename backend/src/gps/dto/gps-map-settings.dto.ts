import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsOptional, Matches, ValidateNested } from 'class-validator';

export const GPS_MAP_LAYERS = [
  { id: 'OSM', name: 'OpenStreetMap', provider: 'OSM' },
  { id: 'GOOGLE_STREET', name: 'Google Map (Street)', provider: 'GOOGLE' },
  { id: 'GOOGLE_TERRAIN', name: 'Google Map (Terrain)', provider: 'GOOGLE' },
  { id: 'GOOGLE_SATELLITE', name: 'Google Map (Satellite)', provider: 'GOOGLE' },
  { id: 'GOOGLE_HYBRID', name: 'Google Map (Mixing)', provider: 'GOOGLE' },
  { id: 'GOOGLE_TRAFFIC', name: 'Google Map (Traffic)', provider: 'GOOGLE' },
  { id: 'ARCGIS_STREET', name: 'ArcGIS (Street)', provider: 'ARCGIS' },
  { id: 'ARCGIS_SATELLITE', name: 'ArcGIS (Satellite)', provider: 'ARCGIS' },
  { id: 'ARCGIS_HYBRID', name: 'ArcGIS (Mixing)', provider: 'ARCGIS' },
] as const;
export type GpsMapLayerId = typeof GPS_MAP_LAYERS[number]['id'];
const ids = GPS_MAP_LAYERS.map(layer => layer.id);
class GpsMapLayerDto {
  @IsIn(ids) id: GpsMapLayerId;
  @IsBoolean() enabled: boolean;
}
export class GpsMapSettingsDto {
  @IsArray() @ArrayMinSize(9) @ArrayMaxSize(9) @ArrayUnique((layer: GpsMapLayerDto) => layer.id) @ValidateNested({ each: true }) @Type(() => GpsMapLayerDto) layers: GpsMapLayerDto[];
  @IsIn(ids) defaultLayer: GpsMapLayerId;
  @IsOptional() @Matches(/^[a-zA-Z0-9_-]{20,200}$/) googleApiKey?: string | null;
}
