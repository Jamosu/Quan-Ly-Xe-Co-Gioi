import { BadRequestException } from '@nestjs/common';
import { Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { SaxesParser } from 'saxes';

type Coordinate = [number, number];
export type OverlayGeometry = { points: { position: Coordinate; name: string; description?: string }[]; lines: Coordinate[][]; polygons: Coordinate[][][] };
type Layer = OverlayGeometry & { id: string; name: string };
type Container = { name: string; kind: string };
type Entry = { path: string; type: string; uncompressedSize: number; stream(): Readable };
const zip = require('unzipper') as { Open: { buffer(input: Buffer): Promise<{ files: Entry[] }> } };
export const KMZ_FILE_LIMIT = 15 * 1024 * 1024;
const XML_LIMIT = 64 * 1024 * 1024;

export async function parseKmz(data: Buffer) {
  const { files } = await zip.Open.buffer(data);
  const entries = files.filter(file => file.type === 'File' && /\.kml$/i.test(file.path));
  const entry = entries.find(file => /^doc\.kml$/i.test(file.path)) ?? (entries.length === 1 ? entries[0] : undefined);
  if (!entry || entry.uncompressedSize > XML_LIMIT) throw new BadRequestException('KMZ cần có doc.kml hoặc duy nhất một tệp KML, tối đa 64 MB sau giải nén.');

  const layers = new Map<string, Layer>();
  const containers: Container[] = [];
  const tags: string[] = [];
  let capture: { text: string; depth: number } | undefined;
  let shape: { type: string; coordinates: Coordinate[][]; invalid: boolean } | undefined;
  let placemarkName = '', placemarkDescription = '';
  let byteCount = 0;
  let pointCount = 0;
  let skipped = 0;
  const parser = new SaxesParser({ xmlns: true });
  parser.on('doctype', () => { throw new BadRequestException('KML chứa khai báo XML không được hỗ trợ.'); });
  parser.on('opentag', tag => {
    const name = tag.local, parent = tags.at(-1);
    tags.push(name);
    if (tags.length > 100) throw new BadRequestException('KML có quá nhiều cấp lồng nhau.');
    if (name === 'Document' || name === 'Folder') containers.push({ name: '', kind: name });
    if (name === 'Placemark') { placemarkName = ''; placemarkDescription = ''; }
    if ((name === 'name' && (parent === 'Folder' || parent === 'Document' || parent === 'Placemark')) || (name === 'description' && parent === 'Placemark') || (name === 'coordinates' && shape)) {
      capture = { text: '', depth: tags.length };
    }
    if (['Point', 'LineString', 'Polygon'].includes(name) && tags.includes('Placemark')) {
      shape = { type: name, coordinates: [], invalid: false };
    }
    if (['GroundOverlay', 'NetworkLink', 'Model', 'Track'].includes(name)) skipped++;
  });
  const append = (value: string) => { if (capture) capture.text += value; };
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', tag => {
    if (capture?.depth === tags.length) {
      const value = capture.text.trim();
      capture = undefined;
      if (tag.local === 'name') {
        if (tags.at(-2) === 'Placemark') placemarkName = value.slice(0, 150);
        else containers.at(-1)!.name = value.slice(0, 100);
      }
      if (tag.local === 'description') placemarkDescription = value.slice(0, 2000);
      if (tag.local === 'coordinates' && shape) {
        const coordinates: Coordinate[] = [];
        for (const tuple of value ? value.split(/\s+/) : []) {
          const [x, y] = tuple.split(',');
          const lng = Number(x), lat = Number(y);
          if (!x || !y || !Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90 || (!lng && !lat)) {
            shape.invalid = true;
            break;
          }
          coordinates.push([lng, lat]);
          if (++pointCount > 1_500_000) throw new BadRequestException('KMZ vượt giới hạn 1.500.000 tọa độ.');
        }
        shape.coordinates.push(coordinates);
      }
    }
    if (shape?.type === tag.local) {
      const { coordinates, type, invalid } = shape;
      shape = undefined;
      const first = coordinates[0];
      const closed = (ring: Coordinate[]) => ring.length >= 4 && ring[0][0] === ring.at(-1)![0] && ring[0][1] === ring.at(-1)![1];
      if (invalid || !first || (type === 'Point' && first.length !== 1) ||
        (type === 'LineString' && first.length < 2) || (type === 'Polygon' && !coordinates.every(closed))) skipped++;
      else {
        const path = containers.slice(containers[0]?.kind === 'Document' ? 1 : 0).map(item => item.name).filter(name => name && name !== 'Entity Features');
        const name = path.join(' / ').slice(0, 250) || 'Đối tượng bản đồ';
        let layer = layers.get(name);
        if (!layer) {
          if (layers.size >= 150) throw new BadRequestException('KMZ vượt giới hạn 150 lớp.');
          layer = { id: String(layers.size + 1), name, points: [], lines: [], polygons: [] };
          layers.set(name, layer);
        }
        if (type === 'Point') layer.points.push({ position: first[0], name: placemarkName, ...(placemarkDescription ? { description: placemarkDescription } : {}) });
        else if (type === 'LineString') layer.lines.push(first);
        else layer.polygons.push(coordinates);
      }
    }
    if (tag.local === 'Document' || tag.local === 'Folder') containers.pop();
    tags.pop();
  });
  const decoder = new StringDecoder('utf8');
  for await (const chunk of entry.stream()) {
    byteCount += chunk.length;
    if (byteCount > XML_LIMIT) throw new BadRequestException('KML vượt giới hạn 64 MB.');
    parser.write(decoder.write(chunk));
  }
  parser.write(decoder.end()).close();
  if (!layers.size) throw new BadRequestException('KMZ không có điểm, đường hoặc đa giác hợp lệ.');
  return { layers: [...layers.values()], skipped };
}

