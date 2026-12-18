import { API_BASE_URL } from '../api/client';
import { useAppStore } from '../store/useAppStore';

export const connectOperationalRealtime = () => {
  const user = useAppStore.getState().currentUser;
  // Grouped Fleet accounts use REST refresh until realtime supports their XN permissions and scope.
  if (user?.permissionGroupId && user.application !== 'UNIT_DISPATCH') return () => {};
  const stream = new EventSource(`${API_BASE_URL}/operational-realtime/stream`, { withCredentials: true });
  stream.addEventListener('operational-update', (message) => {
    try {
      window.dispatchEvent(new CustomEvent('operational-data-updated', { detail: JSON.parse(message.data) }));
    } catch {
      // Ignore malformed realtime data; REST refresh remains authoritative.
    }
  });
  return () => stream.close();
};
