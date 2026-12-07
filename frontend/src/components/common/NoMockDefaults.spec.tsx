import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { AuditUserPopover } from './AuditUserPopover';
import { getVehicleFuelQuotaRate } from '../dispatch/WorkflowActionPanel';

it('does not invent audit users or dates for a record without audit data', () => {
  render(<AuditUserPopover />);
  fireEvent.click(screen.getByTitle('Xem thông tin tạo/sửa'));
  expect(screen.queryByText('admin')).toBeNull();
  expect(screen.queryByText(/14-03-2026|01-08-2026/)).toBeNull();
  expect(screen.getAllByDisplayValue('—').length).toBeGreaterThan(0);
});

it('uses stored fuel quotas including zero and never guesses a quota from a model name', () => {
  expect(getVehicleFuelQuotaRate({ code: 'MK-75', name: 'Máy kéo 75HP' }, 'AGRICULTURE')).toBe(0);
  expect(getVehicleFuelQuotaRate({ fuelQuotaRate: 0, vehicleType: { defaultFuelQuotaRate: 12 } })).toBe(0);
  expect(getVehicleFuelQuotaRate({ vehicleType: { defaultFuelQuotaRate: 17 } })).toBe(17);
});
