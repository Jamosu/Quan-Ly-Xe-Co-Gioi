import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GoogleGpsMap } from './GoogleGpsMap';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('shows Google area and road labels on hover or at a 500 m scale, and hides them when zooming out', async () => {
  let zoom = 12;
  const zoomListeners: Array<() => void> = [];
  let backgroundClick: () => void;
  const selected = vi.fn();
  const closeInfo = vi.fn();
  let closeRegion: () => void;
  const markers: google.maps.MarkerOptions[] = [], roads: unknown[] = [], polygons: unknown[] = [];
  class Point { constructor(public x: number, public y: number) {} }
  class LatLng { constructor(private a: number, private b: number) {} lat() { return this.a; } lng() { return this.b; } }
  class Bounds { extend() { return this; } union() { return this; } isEmpty() { return true; } }
  class Layer { listeners: Record<string, (event?: { latLng: null }) => void> = {}; addListener(name: string, callback: () => void) { this.listeners[name] = callback; return { remove() {} }; } setMap() {} }
  class Circle extends Layer {}
  class Map { addListener(name: string, callback: () => void) { if (name === 'zoom_changed') zoomListeners.push(callback); if (name === 'click') backgroundClick = callback; return { remove() {} }; } setMapTypeId() {} getZoom() { return zoom; } getCenter() { return new LatLng(13.01, 106.01); } getProjection() { return { fromLatLngToPoint: (point: LatLng) => new Point(point.lng(), -point.lat()), fromPointToLatLng: (point: Point) => new LatLng(-point.y, point.x) }; } }
  class Marker extends Layer { constructor(private options: google.maps.MarkerOptions) { super(); markers.push(options); } setLabel(label: google.maps.MarkerLabel | null) { this.options.label = label; } setIcon(icon: google.maps.Icon) { this.options.icon = icon; } }
  class Polyline extends Layer { constructor(public options: google.maps.PolylineOptions) { super(); roads.push(this); } setPath() {} setMap = vi.fn(); }
  class Polygon extends Layer { constructor(public options: google.maps.PolygonOptions) { super(); polygons.push(this); } }
  class InfoWindow { addListener(name: string, callback: () => void) { if (name === 'closeclick') closeRegion = callback; } setContent() {} setPosition() {} open() {} close = closeInfo; }
  vi.stubGlobal('google', { maps: { Map, Marker, Polyline, Polygon, Circle, LatLng, LatLngBounds: Bounds, Point, Size: Point, TrafficLayer: Layer, InfoWindow, ControlPosition: { LEFT_TOP: 1 }, event: { clearInstanceListeners() {}, trigger() {} } } });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  vi.spyOn(HTMLSpanElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 110, height: 18 } as DOMRect);
  const regions = [
    { id: 'road', type: 'polyline', label: 'Đường 94', color: '#16a34a', points: [{ lat: 13, lng: 106 }, { lat: 13.02, lng: 106.02 }], popupHtml: '<b>Đường 94</b>' },
    { id: 'area', type: 'polygon', label: 'Văn phòng 94', color: '#ea580c', points: [{ lat: 13, lng: 106 }, { lat: 13, lng: 106.02 }, { lat: 13.02, lng: 106.02 }] },
  ];
  const { rerender, unmount } = render(<GoogleGpsMap apiKey="test" layer="GOOGLE_STREET" regions={regions} onRegionSelect={selected} />);
  await waitFor(() => expect(markers).toHaveLength(2));
  expect(roads).toHaveLength(1); expect(polygons).toHaveLength(1);
  expect(markers[0].label).toBeNull();
  expect(markers[1].label).toBeNull();
  (roads[0] as Layer).listeners.mouseover();
  expect(markers[0]).toMatchObject({ label: { text: 'Đường 94' } });
  (roads[0] as Layer).listeners.mouseout();
  expect(markers[0].label).toBeNull();
  zoom = 14; act(() => zoomListeners.forEach(listener => listener()));
  expect(markers[0]).toMatchObject({ label: { text: 'Đường 94' } });
  const center = markers[0].position as google.maps.LatLngLiteral;
  expect(center.lat).toBeCloseTo(13.01); expect(center.lng).toBeCloseTo(106.01);
  expect(markers[1]).toMatchObject({ label: { text: 'Văn phòng 94' } });
  const roadOrigin = (markers[0].icon as google.maps.Icon).labelOrigin!;
  const areaOrigin = (markers[1].icon as google.maps.Icon).labelOrigin!;
  expect(Math.abs(roadOrigin.x - areaOrigin.x)).toBeGreaterThan(128);
  for (let refresh = 0; refresh < 3; refresh++) {
    (roads[0] as Layer).listeners.mouseover(); (roads[0] as Layer).listeners.mouseout();
    expect((markers[0].icon as google.maps.Icon).labelOrigin).toEqual(roadOrigin);
    expect((markers[1].icon as google.maps.Icon).labelOrigin).toEqual(areaOrigin);
  }
  zoom = 12; act(() => zoomListeners.forEach(listener => listener()));
  expect(markers.every(marker => marker.label === null)).toBe(true);
  (roads[0] as Layer).listeners.click({ latLng: null });
  closeInfo.mockClear();
  rerender(<GoogleGpsMap apiKey="test" layer="GOOGLE_STREET" regions={[...regions]} selectedRegionId="road" />);
  expect(closeInfo).not.toHaveBeenCalled();
  expect((polygons.at(-1) as Polygon).options).toMatchObject({ strokeColor: '#ea580c', fillColor: '#ea580c', strokeOpacity: 0.22, fillOpacity: 0.025 });
  closeRegion!();
  rerender(<GoogleGpsMap apiKey="test" layer="GOOGLE_STREET" regions={[...regions]} />);
  expect(closeInfo).toHaveBeenCalled();
  rerender(<GoogleGpsMap apiKey="test" layer="GOOGLE_STREET" regions={regions} onRegionSelect={selected} />);
  selected.mockClear(); act(() => backgroundClick!()); expect(selected).toHaveBeenCalledWith('');
  selected.mockClear(); fireEvent.keyDown(window, { key: 'Escape' }); expect(selected).toHaveBeenCalledWith('');
  const path = regions[1].points;
  const progressPath = { points: path.slice(0, 2), color: '#f97316' };
  rerender(<GoogleGpsMap apiKey="test" layer="GOOGLE_STREET" path={path} progressPath={progressPath} />);
  expect((roads.at(-2) as Polyline).options).toMatchObject({ strokeColor: '#0ea5e9', path });
  const progressLine = roads.at(-1) as Polyline;
  expect(progressLine.options).toMatchObject({ strokeColor: '#f97316', path: progressPath.points });
  rerender(<GoogleGpsMap apiKey="test" layer="GOOGLE_STREET" path={path} />);
  expect(progressLine.setMap).toHaveBeenCalledWith(null);
  selected.mockClear(); unmount(); fireEvent.keyDown(window, { key: 'Escape' }); expect(selected).not.toHaveBeenCalled();
});

it.each([[0, 0, -150], [90, 200, 0], [180, 0, 150], [270, -200, 0]])('pins Google heading %s at the same screen quarter and stops following when disabled', async (headingDegrees, x, y) => {
  const pan = vi.fn();
  class Point { constructor(public x: number, public y: number) {} }
  class LatLng { constructor(private a: number, private b: number) {} lat() { return this.a; } lng() { return this.b; } }
  class Bounds {
    empty = true;
    extend() { this.empty = false; return this; }
    union() { return this; }
    isEmpty() { return this.empty; }
  }
  class Map {
    addListener() { return { remove() {} }; }
    setMapTypeId() {}
    setCenter() {}
    setZoom() {}
    getZoom() { return 16; }
    panTo = pan;
    getProjection() { return { fromLatLngToPoint: (point: LatLng) => new Point(point.lng(), -point.lat()), fromPointToLatLng: (point: Point) => ({ lat: -point.y, lng: point.x }) }; }
  }
  class Layer { addListener() {} setMap() {} }
  class InfoWindow { addListener() {} setContent() {} setPosition() {} open() {} close() {} }
  vi.stubGlobal('google', { maps: { Map, Point, LatLng, Size: Point, LatLngBounds: Bounds, Marker: Layer, Circle: Layer, TrafficLayer: Layer, InfoWindow, ControlPosition: { LEFT_TOP: 1 }, event: { clearInstanceListeners() {}, trigger() {} } } });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  const marker = { id: 1, lat: 13, lng: 106, label: 'Xe', iconType: 'truck', headingDegrees };
  const props = { apiKey: 'test', layer: 'GOOGLE_STREET' as const, markers: [marker], selectedId: 1, followSelected: true };
  const { rerender } = render(<GoogleGpsMap {...props} />);
  await waitFor(() => expect(pan).toHaveBeenCalled());
  const initial = pan.mock.calls[pan.mock.calls.length - 1][0];
  expect((marker.lng - initial.lng) * 2 ** 16).toBeCloseTo(0);
  expect((initial.lat - marker.lat) * 2 ** 16).toBeCloseTo(25);
  marker.lat = 13.1;
  rerender(<GoogleGpsMap {...props} markers={[{ ...marker }]} />);
  const center = pan.mock.calls[pan.mock.calls.length - 1][0];
  expect((marker.lng - center.lng) * 2 ** 16).toBeCloseTo(x);
  expect((center.lat - marker.lat) * 2 ** 16).toBeCloseTo(y);
  pan.mockClear();
  rerender(<GoogleGpsMap {...props} followSelected={false} markers={[{ ...marker, lat: 13.2 }]} />);
  expect(pan).not.toHaveBeenCalled();
});

it('adjusts KMZ opacity without replacing the Google Maps data layer', async () => {
  const renderedStyle = vi.fn(), created = vi.fn();
  class Map { addListener() { return { remove() {} }; } setMapTypeId() {} }
  class Bounds { isEmpty() { return true; } }
  class TrafficLayer { setMap() {} }
  class InfoWindow { addListener() {} close() {} }
  class DataLayer {
    constructor() { created(); }
    addGeoJson() { return []; }
    addListener() { return { remove() {} }; }
    setMap() {}
    setStyle(style: (feature: { getGeometry: () => undefined; getProperty: () => undefined }) => unknown) {
      renderedStyle(style({ getGeometry: () => undefined, getProperty: () => undefined }));
    }
  }
  vi.stubGlobal('google', { maps: { Map, TrafficLayer, InfoWindow, LatLngBounds: Bounds, Data: DataLayer, SymbolPath: { CIRCLE: 0 },
    ControlPosition: { LEFT_TOP: 1 }, event: { clearInstanceListeners() {}, trigger() {} } } });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const geometry = { polygons: [], lines: [], points: [] };
  const overlayLayers = [{ key: 'kmz:1', color: '#f97316', data: geometry }, { key: 'kmz:2', color: '#0891b2', data: geometry, ignoreOpacity: true }];
  const { rerender } = render(<GoogleGpsMap apiKey="test" layer="GOOGLE_STREET" overlayLayers={overlayLayers} />);
  await waitFor(() => expect(renderedStyle).toHaveBeenLastCalledWith(expect.objectContaining({ strokeOpacity: 1, fillOpacity: 0.14 })));
  rerender(<GoogleGpsMap apiKey="test" layer="GOOGLE_STREET" overlayLayers={overlayLayers} overlayOpacity={0.5} />);
  expect(renderedStyle).toHaveBeenCalledWith(expect.objectContaining({ strokeColor: '#f97316', strokeOpacity: 0.5, fillOpacity: 0.07, visible: true }));
  expect(renderedStyle).toHaveBeenLastCalledWith(expect.objectContaining({ strokeColor: '#0891b2', strokeOpacity: 1, fillOpacity: 0.14, visible: true }));
  expect(created).toHaveBeenCalledTimes(2);
});
