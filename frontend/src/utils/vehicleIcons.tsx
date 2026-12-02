import React from 'react';
import { xmlEscape } from './gpsPresentation';

export type TracksolidIconType =
  | 'car'
  | 'truck'
  | 'bus'
  | 'taxi'
  | 'motorcycle'
  | 'police'
  | 'scooter'
  | 'heavy_truck'
  | 'van'
  | 'excavator'
  | 'boat'
  | 'concrete_mixer'
  | 'pickup'
  | 'buggy'
  | 'tracker';

/**
 * Clean SVG path data matching Tracksolid Pro icon silhouettes
 */
export const SVG_PATHS: Record<TracksolidIconType, (color: string) => string> = {
  // Car / Sedan side view
  car: (color) => `
    <g fill="${color}">
      <path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.85 7h10.29l1.04 3H5.81l1.04-3zM19 16c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-14 0c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1z"/>
      <circle cx="6.5" cy="15.5" r="1.5" fill="#ffffff"/>
      <circle cx="17.5" cy="15.5" r="1.5" fill="#ffffff"/>
    </g>
  `,

  // Delivery truck side view
  truck: (color) => `
    <g fill="${color}">
      <path d="M20 8h-3V4H1v13h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-5l-4-4zm-5-2v7H3V6h12zm-9 13c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm12 0c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm2-7h-3V9.5h2.5L19 12z"/>
    </g>
  `,

  // Bus front view
  bus: (color) => `
    <g fill="${color}">
      <path d="M4 16c0 .88.39 1.67 1 2.22V20c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h8v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1.78c.61-.55 1-1.34 1-2.22V6c0-3.5-3.58-4-8-4s-8 .5-8 4v10zm3.5 1c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm9 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm1.5-6H6V6h12v5z"/>
    </g>
  `,

  // Taxi front view with roof sign
  taxi: (color) => `
    <g fill="${color}">
      <path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5H15V3H9v2H6.5c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.85 7h10.29l1.04 3H5.81l1.04-3zM7.5 17c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm9 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"/>
    </g>
  `,

  // Motorcycle side view
  motorcycle: (color) => `
    <g fill="${color}">
      <path d="M19.44 9.03L15.41 5H11v2h3.59l2 2H5c-2.8 0-5 2.2-5 5s2.2 5 5 5c2.46 0 4.45-1.69 4.9-4h4.2c.45 2.31 2.44 4 4.9 4 2.8 0 5-2.2 5-5 0-2.55-1.92-4.63-4.46-4.97zM5 17c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3zm14 0c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3z"/>
      <path d="M10 9.5l2-3.5h3l-2.5 4.5H10z"/>
    </g>
  `,

  // Police car front view
  police: (color) => `
    <g fill="${color}">
      <path d="M10 2h4v2h-4z"/>
      <path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.85 7h10.29l1.04 3H5.81l1.04-3zM7.5 17c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm9 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"/>
    </g>
  `,

  // Scooter rider front view
  scooter: (color) => `
    <g fill="${color}">
      <circle cx="12" cy="4" r="2"/>
      <path d="M15 8h-6c-.55 0-1 .45-1 1v4h2v6h4v-6h2V9c0-.55-.45-1-1-1z"/>
      <path d="M7 11h10v2H7z"/>
      <circle cx="12" cy="20" r="2"/>
    </g>
  `,

  // Heavy Truck / Trailer / Dump truck front view
  heavy_truck: (color) => `
    <g fill="${color}">
      <path d="M20 8h-1V4c0-1.1-.9-2-2-2H7c-1.1 0-2 .9-2 2v4H4c-1.1 0-2 .9-2 2v7c0 1.1.9 2 2 2v2c0 .55.45 1 1 1h2c.55 0 1-.45 1-1v-2h8v2c0 .55.45 1 1 1h2c.55 0 1-.45 1-1v-2c1.1 0 2-.9 2-2v-7c0-1.1-.9-2-2-2zM7 4h10v4H7V4zm-1 9c-.83 0-1.5-.67-1.5-1.5S5.17 10 6 10s1.5.67 1.5 1.5S6.83 13 6 13zm12 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zM15 16H9v-2h6v2z"/>
    </g>
  `,

  // Cargo Van side view
  van: (color) => `
    <g fill="${color}">
      <path d="M20 8h-3V5H1v12h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-6l-3-3zm-5-1v6H3V7h12zm-9 12c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm12 0c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm2-6h-3V9.5h2.2L19 13z"/>
    </g>
  `,

  // Crawler Excavator side view with arm and bucket
  excavator: (color) => `
    <g fill="${color}">
      <!-- Crawler tracks -->
      <path d="M2 18h16c1.1 0 2-.9 2-2s-.9-2-2-2H2c-1.1 0-2 .9-2 2s.9 2 2 2zm1-2.5c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm5 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm5 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm5 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1z"/>
      <!-- Cab body -->
      <path d="M3 13h10v-5H6l-3 5z"/>
      <!-- Boom, arm and bucket -->
      <path d="M12 9l5-5 3 2-4 5h-2z"/>
      <path d="M18 4l4 1-1 3-3-2z"/>
      <path d="M22 6l2 3-1 2-2-1z"/>
    </g>
  `,

  // Boat / Ship on water
  boat: (color) => `
    <g fill="${color}">
      <path d="M20 16.5c-.7 0-1.37-.17-1.98-.48-.6.31-1.28.48-1.98.48-.7 0-1.37-.17-1.98-.48-.6.31-1.28.48-1.98.48-.7 0-1.37-.17-1.98-.48-.6.31-1.28.48-1.98.48-.7 0-1.37-.17-1.98-.48-.6.31-1.28.48-1.98.48-.7 0-1.37-.17-1.98-.48-.6.31-1.28.48-1.98.48L1 15l2-8h18l2 8-1 .5c-.61-.31-1.28-.48-2-.48z"/>
      <path d="M6 5h5v2H6zm6-2h3v4h-3z"/>
    </g>
  `,

  // Concrete Mixer / Tanker truck
  concrete_mixer: (color) => `
    <g fill="${color}">
      <path d="M22 13l-3-5h-4l3 5h4zm-8-5l-5 2-2 5h7V8z"/>
      <path d="M1 16h2c0 1.66 1.34 3 3 3s3-1.34 3-3h4c0 1.66 1.34 3 3 3s3-1.34 3-3h3v-2h-3l-2-6H6L2 12v4zm5 2c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm11 0c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1z"/>
    </g>
  `,

  // Tractor / Pickup
  pickup: (color) => `
    <g fill="${color}">
      <path d="M19 12h-2V7h-6l-3 5H1v5h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h3v-3l-2-2zm-6-3h3v3h-5.2l2.2-3zM6 18c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm12 0c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1z"/>
      <!-- Exhaust pipe / roll bar for tractor look -->
      <path d="M13 4h1v3h-1z"/>
    </g>
  `,

  // Golf cart / Buggy
  buggy: (color) => `
    <g fill="${color}">
      <path d="M18 10h-2L14 4H7v2h6l1.5 4H5L3 13v4h2c0 1.66 1.34 3 3 3s3-1.34 3-3h4c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-4l-2-3zm-13 8c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm12 0c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1z"/>
      <path d="M6 3h10v1.5H6z"/>
    </g>
  `,

  // Server / Hardware Tracker
  tracker: (color) => `
    <g fill="${color}">
      <rect x="3" y="3" width="18" height="5" rx="1.5"/>
      <rect x="3" y="10" width="18" height="5" rx="1.5"/>
      <rect x="3" y="17" width="18" height="5" rx="1.5"/>
      <circle cx="6" cy="5.5" r="1" fill="#ffffff"/>
      <circle cx="6" cy="12.5" r="1" fill="#ffffff"/>
      <circle cx="6" cy="19.5" r="1" fill="#ffffff"/>
    </g>
  `,
};

/**
 * Resolve which Tracksolid icon fits best for a given vehicle
 */
export const isBuiltinVehicleIcon = (code: string) => Object.prototype.hasOwnProperty.call(SVG_PATHS, code);

export function resolveVehicleIconType(vehicle?: { gpsIcon?: string | null }): string {
  return vehicle?.gpsIcon || 'tracker';
}

export function vehicleIconContent(type: string, color: string, imageDataUrl?: string | null): string {
  if (imageDataUrl && /^data:image\/(png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(imageDataUrl)) {
    const maskId = `gps-icon-${crypto.randomUUID()}`;
    return `<defs><mask id="${maskId}" style="mask-type:alpha"><image href="${imageDataUrl}" width="24" height="24" preserveAspectRatio="xMidYMid meet"/></mask></defs><rect width="24" height="24" fill="${color}" mask="url(#${maskId})"/>`;
  }
  return (isBuiltinVehicleIcon(type) ? SVG_PATHS[type as TracksolidIconType] : SVG_PATHS.tracker)(color);
}

/**
 * React Component for Vehicle Icon
 */
export const VehicleIcon: React.FC<{
  type?: string;
  color?: string;
  className?: string;
  size?: number;
  imageDataUrl?: string | null;
}> = ({ type = 'truck', color = 'currentColor', className = 'w-4 h-4', size, imageDataUrl }) => {
  const style = size ? { width: size, height: size } : undefined;

  return (
    <svg
      viewBox="0 0 24 24"
      className={`inline-block shrink-0 ${className}`}
      style={style}
      dangerouslySetInnerHTML={{ __html: vehicleIconContent(type, color, imageDataUrl) }}
    />
  );
};

/**
 * Generate Leaflet HTML Pin Icon with dynamic status color and Tracksolid silhouette
 */
export function createLeafletVehicleIconHtml(options: {
  iconType: string;
  statusColor: string;
  label: string;
  selected?: boolean;
  imageDataUrl?: string | null;
}): string {
  const { iconType, statusColor, label, selected, imageDataUrl } = options;
  const iconSvg = vehicleIconContent(iconType, statusColor, imageDataUrl);

  const selectedRing = selected
    ? `box-shadow: 0 0 0 2px #ffffff, 0 0 0 4px ${statusColor}, 0 4px 10px rgba(0,0,0,0.35); transform: scale(1.05); z-index: 999;`
    : `box-shadow: 0 2px 8px rgba(0,0,0,0.3);`;

  return `
    <div class="thaco-gps-marker-container" style="position: relative; display: flex; flex-direction: column; align-items: center; cursor: pointer; user-select: none;">
      <!-- Vehicle Plate/Code Label Pill -->
      <div style="
        background: rgba(15, 23, 42, 0.9);
        color: #ffffff;
        font-size: 10px;
        font-weight: 700;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        padding: 1px 5px;
        border-radius: 9999px;
        white-space: nowrap;
        margin-bottom: 2px;
        box-shadow: 0 1px 4px rgba(0,0,0,0.4);
        border: 1px solid rgba(255,255,255,0.4);
        pointer-events: none;
      ">
        ${xmlEscape(label)}
      </div>

      <!-- Vehicle Icon Badge -->
      <div style="
        width: 30px;
        height: 30px;
        background: #ffffff;
        border: 2px solid ${statusColor};
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.2s ease;
        ${selectedRing}
      ">
        <svg viewBox="0 0 24 24" style="width: 20px; height: 20px; display: block;">
          ${iconSvg}
        </svg>
      </div>

      <!-- Arrow Pointer -->
      <div style="
        width: 0;
        height: 0;
        border-left: 4px solid transparent;
        border-right: 4px solid transparent;
        border-top: 5px solid ${statusColor};
        margin-top: -1px;
      "></div>
    </div>
  `;
}
