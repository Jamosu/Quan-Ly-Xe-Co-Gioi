import { createContext, useContext, type ReactNode } from 'react';
import { useWorkflowAlerts } from './useWorkflowAlerts';

const Notifications = createContext<ReturnType<typeof useWorkflowAlerts> | null>(null);
export const useNotifications = () => useContext(Notifications);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const feed = useWorkflowAlerts();
  return <Notifications.Provider value={feed}>{children}</Notifications.Provider>;
}
