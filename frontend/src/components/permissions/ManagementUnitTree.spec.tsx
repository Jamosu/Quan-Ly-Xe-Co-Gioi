import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { ManagementUnitTree } from './ManagementUnitTree';
import { DriverManagementUnit } from '../../api/driverManagementApi';
vi.mock('../../hooks/useScopeCatalog', () => ({ useScopeCatalog: () => [{ code: 'KOUN_MOM', name: 'Koun Mom' }] }));

const units = [
  { id: 1, code: 'AREA', name: 'Khu vực DP', level: 'OWNER', complexCode: 'KOUN_MOM', managementRegion: { code: 'DP', name: 'DP' } },
  { id: 2, code: 'XN1', name: 'XN Chuối DP1'.normalize('NFD'), level: 'TEAM', complexCode: 'KOUN_MOM', parentId: 1 },
  { id: 3, code: 'DONVI', name: 'Đơn vị GNVC', level: 'TEAM', complexCode: 'KOUN_MOM', parentId: 2 },
  { id: 4, code: 'XN2', name: 'XN Chuối DP2', level: 'TEAM', complexCode: 'KOUN_MOM', parentId: 1 },
] as DriverManagementUnit[];
function Example({ single = false }: { single?: boolean }) { const [value, setValue] = useState<number[]>([]); return <><ManagementUnitTree ariaLabel="Phạm vi" units={units} multiple={!single} selectableIds={single ? [2, 4] : undefined} value={value} onChange={setValue} /><output>{value.join(',')}</output></>; }
it('replaces redundant child grants with their parent and shows inherited scope', () => {
  render(<Example />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Cấp quyền XN1' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Cấp quyền AREA' }));
  expect(screen.getByRole('status')).toHaveTextContent('1');
  expect(screen.getByRole('checkbox', { name: 'Cấp quyền XN1' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Cấp quyền XN1' })).toBeDisabled();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'GNVC' } });
  expect(screen.getByRole('checkbox', { name: 'Cấp quyền DONVI' })).toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Cấp quyền AREA' }));
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});
it('places all units directly below a region without a nested team tier or changing selected IDs', () => {
  render(<Example />);
  const enterprise = screen.getByRole('checkbox', { name: 'Cấp quyền XN1' }).closest('li')!;
  const unit = screen.getByRole('checkbox', { name: 'Cấp quyền DONVI' }).closest('li')!;
  expect(enterprise.parentElement).toBe(unit.parentElement);
  expect(enterprise.querySelector('ul')).toBeNull();
  expect(screen.queryByText(/đội và tổ/)).toBeNull();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Cấp quyền DONVI' }));
  expect(screen.getByRole('status')).toHaveTextContent('3');
});
it('searches normalized names, keeps ancestors visible and enforces one explicit unit', () => {
  render(<Example single />);
  expect(screen.getByRole('checkbox', { name: 'Cấp quyền AREA' })).toBeDisabled();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Chuối' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Cấp quyền XN1' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Cấp quyền XN2' }));
  expect(screen.getByRole('status')).toHaveTextContent('4');
  expect(screen.getByRole('checkbox', { name: 'Cấp quyền XN1' })).not.toBeChecked();
});

it('removes restrictions only for the chosen complex, even during search', () => {
  const onChange = vi.fn();
  const other = { ...units[0], id: 5, complexCode: 'SNOUL', code: 'SN' };
  render(<ManagementUnitTree ariaLabel="Phạm vi" units={[...units, other]} allowWholeComplex value={[2, 4, 5]} onChange={onChange} />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'XN1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Toàn KLH Koun Mom' }));
  expect(onChange).toHaveBeenCalledWith([5]);
});
