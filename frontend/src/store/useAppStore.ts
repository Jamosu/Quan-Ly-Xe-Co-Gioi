import { create } from 'zustand';

export interface AlertItem {
  id: string | number;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  category?: string;
  alertType?: string;
  sourceType?: string;
  sourceId?: string;
  status?: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'DISMISSED';
  isRead?: boolean;
  readAt?: string | Date | null;
  occurredAt?: string | Date;
  title: string;
  message: string;
  location?: string;
  unit?: string;
  vehicle?: { id: number; code: string; plate: string; name?: string; category?: string };
  implement?: { id: number; code: string; name: string; status?: string; technicalCondition?: string };
  driver?: { id: number; fullName: string; phone?: string };
  handledBy?: { id: number; fullName: string };
  handlingReason?: string;
  targetUrl?: string;
  overdueDiary?: { unitName: string; count: number; canExplain: boolean };
  pendingDiary?: { count: number };
  metadataJson?: {
    expiryDate?: string;
    remainingDays?: number;
    complianceType?: string;
    [key: string]: unknown;
  } | null;
  createdAt: string | Date;
}

export interface HeaderAlert {
  type: 'error' | 'warning' | 'info' | 'success';
  message: string;
  detail?: string;
  source?: 'connection' | 'gps-rate-limit';
}

export interface AuthUser {
  permissionGroupId?: number | null;
  application?: 'FLEET' | 'UNIT_DISPATCH';
  managementUnitIds?: number[];
  id: number | string;
  code?: string;
  username: string;
  fullName: string;
  role: string;
  unit?: string;
  assignedUnit?: string;
  email?: string;
  phone?: string;
  avatarUrl?: string;
  complexCode?: string;
  complexName?: string;
}

export interface AppState {
  selectedKLH: string;
  selectedRegion: string;
  selectedManagementUnit: string;
  isSidebarCollapsed: boolean;
  activeEmergencyCount: number;
  systemAlerts: AlertItem[];
  isGlobalRefreshing: boolean;
  headerAlert: HeaderAlert | null;
  currentUser: AuthUser | null;
  setSelectedKLH: (klh: string) => void;
  setSelectedRegion: (region: string) => void;
  setSelectedManagementUnit: (id: string) => void;
  resetHeaderScope: () => void;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setEmergencyCount: (count: number) => void;
  setSystemAlerts: (alerts: AlertItem[]) => void;
  markAlertRead: (id: string | number, readAt?: string | Date) => void;
  setGlobalRefreshing: (refreshing: boolean) => void;
  setHeaderAlert: (alert: HeaderAlert | null) => void;
  setCurrentUser: (user: AuthUser | null) => void;
  logout: () => void;
}

const getSavedUser = (): AuthUser | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem('thaco_auth_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const savedKLH = typeof window !== 'undefined' && typeof localStorage !== 'undefined' && localStorage?.getItem ? localStorage.getItem('thaco_selected_klh') || 'ALL' : 'ALL';
const savedRegion = typeof window !== 'undefined' && typeof localStorage !== 'undefined' && localStorage?.getItem ? localStorage.getItem('thaco_selected_region') || 'ALL' : 'ALL';

export const useAppStore = create<AppState>((set) => ({
  selectedKLH: savedKLH,
  selectedRegion: savedRegion,
  selectedManagementUnit: localStorage.getItem('thaco_selected_management_unit') || 'ALL',
  isSidebarCollapsed: false,
  activeEmergencyCount: 0,
  systemAlerts: [],
  isGlobalRefreshing: false,
  headerAlert: null,
  currentUser: getSavedUser(),
  setSelectedKLH: (klh) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('thaco_selected_klh', klh);
    }
    set((state) => {
      if (state.selectedKLH !== klh) {
        if (typeof window !== 'undefined') {
          localStorage.setItem('thaco_selected_region', 'ALL');
        }
        localStorage.removeItem('thaco_selected_management_unit');
        return { selectedKLH: klh, selectedRegion: 'ALL', selectedManagementUnit: 'ALL' };
      }
      return { selectedKLH: klh };
    });
  },
  setSelectedRegion: (region) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('thaco_selected_region', region);
    }
    localStorage.removeItem('thaco_selected_management_unit');
    set({ selectedRegion: region, selectedManagementUnit: 'ALL' });
  },
  setSelectedManagementUnit: (id) => {
    localStorage.setItem('thaco_selected_management_unit', id);
    set({ selectedManagementUnit: id });
  },
  resetHeaderScope: () => {
    localStorage.removeItem('thaco_selected_klh');
    localStorage.removeItem('thaco_selected_region');
    localStorage.removeItem('thaco_selected_management_unit');
    set({ selectedKLH: 'ALL', selectedRegion: 'ALL', selectedManagementUnit: 'ALL' });
  },
  toggleSidebar: () => set((state) => ({ isSidebarCollapsed: !state.isSidebarCollapsed })),
  setSidebarCollapsed: (collapsed) => set({ isSidebarCollapsed: collapsed }),
  setEmergencyCount: (count) => set({ activeEmergencyCount: count }),
  setSystemAlerts: (alerts) => set({
    systemAlerts: alerts,
    activeEmergencyCount: alerts.filter((alert) => !alert.isRead).length,
  }),
  markAlertRead: (id, readAt = new Date().toISOString()) => set((state) => {
    const alerts = state.systemAlerts.map((alert) => String(alert.id) === String(id)
      ? { ...alert, isRead: true, readAt }
      : alert);
    return { systemAlerts: alerts, activeEmergencyCount: alerts.filter((alert) => !alert.isRead).length };
  }),
  setGlobalRefreshing: (refreshing) => set({ isGlobalRefreshing: refreshing }),
  setHeaderAlert: (alert) => set({ headerAlert: alert }),
  setCurrentUser: (user) => {
    if (typeof window !== 'undefined') {
      if (user) {
        sessionStorage.setItem('thaco_auth_user', JSON.stringify(user));
      } else {
        sessionStorage.removeItem('thaco_auth_user');
      }
    }
    set({ currentUser: user });
  },
  logout: () => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('thaco_agri_jwt_token');
      sessionStorage.removeItem('thaco_auth_user');
      localStorage.removeItem('thaco_agri_jwt_token');
    }
    set({ currentUser: null });
  },
}));
