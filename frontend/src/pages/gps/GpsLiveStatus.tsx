import React from 'react';
import { GpsStatusSummary } from '../../components/fleet/GpsStatusSummary';
import { gpsStatusText } from '../../utils/gpsPresentation';
import { useGpsVehicles } from './useGpsVehicles';

export function GpsLiveStatus({ vehicleId }: { vehicleId?: number }) {
  const { vehicles, loading, error } = useGpsVehicles();
  if (error) return <span role="alert" className="text-xs text-amber-800">{error}</span>;
  if (vehicleId == null) return <GpsStatusSummary vehicles={vehicles} loading={loading} />;
  const vehicle = vehicles.find(v => v.id === vehicleId);
  return <span>{loading ? 'Đang tải…' : vehicle ? gpsStatusText(vehicle) : 'Chưa xác định'}</span>;
}
