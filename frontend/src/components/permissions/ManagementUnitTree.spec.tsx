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

it('selects only the chosen complex, including units hidden by search', () => {
  const onChange = vi.fn();
  const other = { ...units[0], id: 5, complexCode: 'SNOUL', code: 'SN' };
  render(<ManagementUnitTree ariaLabel="Phạm vi" units={[...units, other]} allowWholeComplex value={[2, 5]} onChange={onChange} />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'XN1' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn tất cả Koun Mom' }));
  expect(onChange).toHaveBeenCalledWith([5, 1, 2, 3, 4]);
});

it('lets the user exclude one of ten units without retaining its regional grant', () => {
  const rows = [units[0], ...Array.from({ length: 10 }, (_, i) => ({ ...units[1], id: i + 2, code: 'U' + i }))];
  function Form() {
    const [ids, setIds] = useState<number[]>([]);
    return <><ManagementUnitTree ariaLabel="Phạm vi" units={rows} allowWholeComplex value={ids} onChange={setIds} /><output>{ids.join(',')}</output></>;
  }
  render(<Form />);
  const all = screen.getByRole('checkbox', { name: 'Chọn tất cả Koun Mom' });
  fireEvent.click(screen.getByRole('button', { name: 'Koun Mom' }));
  fireEvent.click(all);
  expect(screen.getByText('Chọn tất cả (10/10)')).toBeVisible();
  const excluded = screen.getByRole('checkbox', { name: 'Cấp quyền U4' });
  expect(excluded).toBeChecked();
  fireEvent.click(excluded);
  expect(excluded).not.toBeChecked();
  expect(all).toBePartiallyChecked();
  expect(screen.getByText('Chọn tất cả (9/10)')).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent(/^2,3,4,5,7,8,9,10,11$/);
  fireEvent.click(all);
  fireEvent.click(all);
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});
