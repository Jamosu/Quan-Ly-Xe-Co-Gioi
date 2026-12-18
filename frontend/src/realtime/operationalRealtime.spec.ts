import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAppStore } from '../store/useAppStore';
import { connectOperationalRealtime } from './operationalRealtime';

vi.mock('../api/client', () => ({ API_BASE_URL: 'http://localhost:3001/api' }));
const stream = { addEventListener: vi.fn(), close: vi.fn() };
const previousUser = useAppStore.getState().currentUser;
let constructor: ReturnType<typeof vi.fn>;
beforeEach(() => { constructor = vi.fn(() => stream); vi.stubGlobal('EventSource', constructor); vi.clearAllMocks(); });
afterEach(() => { useAppStore.setState({ currentUser: previousUser }); });

it('does not repeatedly open a forbidden stream for grouped Fleet accounts', () => {
  useAppStore.setState({ currentUser: { id: '227', role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 17 } as never });
  const close = connectOperationalRealtime(); close();
  expect(constructor).not.toHaveBeenCalled();
});

it.each([
  { role: 'SUPER_ADMIN', application: 'FLEET', permissionGroupId: null },
  { role: 'FARM_MANAGER', application: 'UNIT_DISPATCH', permissionGroupId: 17 },
])('preserves the existing realtime connection for $application/$role', user => {
  useAppStore.setState({ currentUser: { id: '1', ...user } as never });
  const close = connectOperationalRealtime();
  expect(constructor).toHaveBeenCalledWith('http://localhost:3001/api/operational-realtime/stream', { withCredentials: true });
  expect(stream.addEventListener).toHaveBeenCalledWith('operational-update', expect.any(Function));
  close(); expect(stream.close).toHaveBeenCalledOnce();
});
