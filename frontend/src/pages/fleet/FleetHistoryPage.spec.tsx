import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FleetHistoryPage } from './FleetHistoryPage';
import { useAppStore } from '../../store/useAppStore';
import { useFilterStore } from '../../store/useFilterStore';

const mocks = vi.hoisted(() => ({
  getVehicles: vi.fn(),
  getFleetHistoryEvents: vi.fn(),
  getScopeCatalog: vi.fn(),
}));

vi.mock('../../api/client', () => ({
  apiService: {
    getVehicles: mocks.getVehicles,
    getFleetHistoryEvents: mocks.getFleetHistoryEvents,
  },
}));

vi.mock('../../api/catalogsApi', () => ({
  catalogsApi: {
    getScopeCatalog: mocks.getScopeCatalog,
  },
}));

describe('FleetHistoryPage (/bao-cao/lich-su-xe)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 20, y: 20, top: 20, left: 20, right: 340, bottom: 56, width: 320, height: 36, toJSON: () => ({}) });
    useAppStore.setState({ selectedKLH: 'ALL', selectedRegion: 'ALL', selectedManagementUnit: 'ALL' });
    useFilterStore.setState({ searchTerm: '', selectedUnit: 'ALL' });
    mocks.getScopeCatalog.mockResolvedValue([{ code: 'KOUN_MOM', name: 'KLH Koun Mom' }]);
    mocks.getVehicles.mockResolvedValue([
      {
        id: 'V10',
        internalCode: 'CHT-MĐA-001',
        plateNumber: '70C-12345',
        brandModel: 'Máy đào KOBELCO',
        vehicleCategory: 'Máy đào',
        assetGroup: 'MAY_CONG_TRINH',
        teamUnit: 'CGTC DP',
        complexCode: 'KOUN_MOM',
        status: 'maintenance',
        rawStatus: 'BAO_DUONG',
        yearManufactured: 2022,
        klhName: 'KLH Koun Mom',
        currentDriver: '',
        currentOdoKm: 0,
        currentEngineHours: 100,
      },
      {
        id: 'V11',
        internalCode: 'XT-HW-002',
        plateNumber: '70C-99999',
        brandModel: 'Xe tải Howo',
        vehicleCategory: 'Xe tải',
        assetGroup: 'XE_VAN_TAI_CONG_VU',
        teamUnit: 'Đội vận tải',
        complexCode: 'KOUN_MOM',
        status: 'idle',
        rawStatus: 'CHO_PHAN_CONG',
        yearManufactured: 2023,
        klhName: 'KLH Koun Mom',
        currentDriver: '',
        currentOdoKm: 500,
        currentEngineHours: 20,
      },
    ]);
    mocks.getFleetHistoryEvents.mockResolvedValue({
      data: [{
        id: 'MR-1',
        code: 'BD-1',
        title: 'Bảo dưỡng định kỳ',
        description: 'Thay nhớt 500h',
        meta: '01/12/2026',
        actionText: 'Xem biên bản',
        badgeType: 'bts',
        createdAt: '2026-12-01T08:00:00Z',
        vehicleId: 10,
        vehicleCode: 'CHT-MĐA-001',
      }],
      total: 1,
      totalPages: 1,
      stats: { totalEvents: 1, btsCount: 1, driverCount: 0, deliveryCount: 0, diaryCount: 0, alertCount: 0 },
    });
  });

  it('renders vehicle lookup with filters, filters vehicle list, and queries selected vehicle events with date/search filters', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/bao-cao/lich-su-xe']}>
        <FleetHistoryPage singleVehicle />
      </MemoryRouter>,
    );

    await screen.findAllByText('CHT-MĐA-001');
    expect(screen.getByLabelText('Xe cần tra cứu')).toBeInTheDocument();
    expect(screen.getByLabelText('Lọc khu liên hợp')).toBeInTheDocument();
    expect(screen.getByLabelText('Lọc đơn vị quản lý')).toBeInTheDocument();
    expect(screen.getByLabelText('Lọc nhóm xe')).toBeInTheDocument();
    expect(screen.getByLabelText('Lọc trạng thái xe')).toBeInTheDocument();

    // Filter by asset group -> only Máy công trình should stay visible
    await user.click(screen.getByLabelText('Lọc nhóm xe'));
    await user.click(await screen.findByRole('option', { name: /Máy công trình/i }));
    expect(screen.getAllByText('CHT-MĐA-001').length).toBeGreaterThan(0);
    expect(screen.queryByText('XT-HW-002')).not.toBeInTheDocument();

    // Select the filtered vehicle from the quick-pick list
    await user.click(screen.getAllByRole('button', { name: 'Xem lịch sử' })[0]);
    await screen.findByText('Bảo dưỡng định kỳ');

    // Apply date range and event search filters
    await user.type(screen.getByLabelText('Từ ngày'), '2026-11-01');
    await user.type(screen.getByLabelText('Đến ngày'), '2026-12-31');
    await user.type(screen.getByLabelText('Tìm nội dung sự kiện'), 'nhớt');

    await waitFor(() => {
      expect(mocks.getFleetHistoryEvents).toHaveBeenLastCalledWith(expect.objectContaining({
        vehicleId: 10,
        fromDate: '2026-11-01',
        toDate: '2026-12-31',
        search: 'nhớt',
        sortDirection: 'desc',
      }));
    });
  });
});
