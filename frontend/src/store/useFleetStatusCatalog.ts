import { create } from 'zustand';

export const defaultVehicleStatusNames = {
  HOAT_DONG: 'Đang làm việc', CHO_PHAN_CONG: 'Đang chờ vận hành',
  BAO_DUONG: 'Bảo dưỡng / Cần bảo dưỡng', SUA_CHUA: 'Hư hỏng / Cần sửa chữa',
  DANG_XU_LY_XUONG: 'Đang sửa chữa / Bảo dưỡng', TAM_DUNG: 'Tạm dừng',
};
export type VehicleStatusCode = keyof typeof defaultVehicleStatusNames;
export const useFleetStatusCatalog = create<{
  names: typeof defaultVehicleStatusNames;
  setItems: (items: Array<{ code: string; name: string }>) => void;
}>((set, get) => ({
  names: defaultVehicleStatusNames,
  setItems: items => {
    const names = { ...defaultVehicleStatusNames };
    for (const item of items) {
      if (Object.prototype.hasOwnProperty.call(names, item.code) && typeof item.name === 'string' && item.name.trim())
        names[item.code as VehicleStatusCode] = item.name.trim();
    }
    if (JSON.stringify(names) !== JSON.stringify(get().names)) set({ names });
  },
}));
export const vehicleStatusName = (code: string) => useFleetStatusCatalog.getState().names[code as VehicleStatusCode] || code;
