import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { FleetWorkContext, WorkAsset } from '../../api/fleetWorkApi';
import { WorkAssetPicker } from './WorkAssetPicker';
import { chooseSelect, openSelect } from '../../test/selectText';

const asset = (id: number, assetGroup: string, name: string): WorkAsset => ({ id, assetGroup, name, code: `TS-${id}`, type: 'VEHICLE', allowedJobIds: [] });
const primary = [asset(1, 'MAY_CONG_TRINH', 'Máy ủi'), asset(2, 'MAY_NONG_NGHIEP', 'Máy kéo'), asset(3, 'XE_VAN_TAI_CONG_VU', 'Xe tải')];
const generator = asset(4, 'THIET_BI_PHU_TRO', 'Máy phát điện'), other = asset(5, 'TAI_SAN_KHAC', 'Tài sản khác');
const refs: FleetWorkContext = { units: [], jobs: [], drivers: [], assets: [...primary, generator], otherAssets: [generator, other, primary[0]] };
function Form() {
  const [keys, setKeys] = useState(['', '']);
  return <><WorkAssetPicker context={refs} assetKey={keys[0]} otherKey={keys[1]} onChange={(main, extra) => setKeys([main, extra])} /><output aria-label="Tài sản đã chọn">{keys.join('|')}</output></>;
}
afterEach(cleanup);
const pick = (label: string, key: string) => {
  chooseSelect(screen.getByLabelText(label), key);
};

it('keeps all three primary groups in Vehicle and group 4/5 in Other even if a response mixes them', () => {
  render(<Form />);
  openSelect(screen.getByLabelText('Xe giao công việc'));
  for (const row of primary) expect(screen.getByText(`${row.name} · ${row.code}`)).toBeVisible();
  expect(screen.queryByText(/Máy phát điện/)).toBeNull();
  fireEvent.keyDown(screen.getByLabelText('Xe giao công việc'), { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Khác xe' }));
  openSelect(screen.getByLabelText('Khác xe giao công việc'));
  expect(screen.getByText('Máy phát điện · TS-4')).toBeVisible();
  expect(screen.getByText('Tài sản khác · TS-5')).toBeVisible();
  expect(screen.queryByText('Máy ủi · TS-1')).toBeNull();
});

it('selects Vehicle and Other together and clears either independently', () => {
  render(<Form />);
  pick('Xe giao công việc', 'VEHICLE:1');
  fireEvent.click(screen.getByRole('button', { name: 'Khác xe' }));
  pick('Khác xe giao công việc', 'VEHICLE:4');
  expect(screen.getByLabelText('Tài sản đã chọn')).toHaveTextContent('VEHICLE:1|VEHICLE:4');
  expect(screen.getByLabelText('Xe giao công việc')).toHaveValue('Máy ủi · TS-1');
  expect(screen.getByLabelText('Khác xe giao công việc')).toHaveValue('Máy phát điện · TS-4');
  expect(screen.queryByText(/Máy công trình · Máy nông nghiệp/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Xe' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Khác xe' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Xe' }));
  expect(screen.getByLabelText('Tài sản đã chọn')).toHaveTextContent('|VEHICLE:4');
  expect(screen.queryByLabelText('Xe giao công việc')).toBeNull();
});

it.each(['Máy kéo', 'TS-2'])('finds the same equipment by %s', term => {
  render(<Form />);
  const search = screen.getByLabelText('Xe giao công việc');
  openSelect(search);
  fireEvent.change(search, { target: { value: term } });
  expect(screen.getByRole('option', { name: 'Máy kéo · TS-2' })).toBeVisible();
  expect(screen.queryByRole('option', { name: 'Xe tải · TS-3' })).toBeNull();
});
