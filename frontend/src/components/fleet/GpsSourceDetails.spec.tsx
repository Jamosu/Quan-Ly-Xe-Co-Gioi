import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { GpsSourceDetails } from './GpsSourceDetails';

it('displays original device fields and nested sensors while retaining zeros and missing data', () => {
  render(<GpsSourceDetails device={{ reMark: 'Ghi chú nguồn', carFrame: 'VIN-GPS', driverName: 'Tài xế nguồn' }} location={{ locDesc: null, speed: 0, gpsSignal: 0, humidity: 0, confidence: false, sensorHumTemList: [{ temperature: 26 }] }} />);
  expect(screen.getByText('VIN-GPS')).toBeVisible();
  expect(screen.getByText('Ghi chú nguồn', { selector: 'dd' })).toBeVisible();
  expect(screen.getAllByText('0')).toHaveLength(3);
  expect(screen.getByText('false')).toBeVisible();
  expect(screen.getByText('[{"temperature":26}]')).toBeVisible();
  expect(screen.getByText('Thông tin vị trí').parentElement).toHaveTextContent('—');
  expect(screen.getByText(/Mức tín hiệu GSM/)).toBeVisible();
});
