import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { useAppStore } from '../../store/useAppStore';

export type Task = {
  title: string;
  steps: string[];
  result: string;
  access?: string | (() => boolean);
  image?: string;
};
export type Topics = Record<string, Task[]>;
export const task = (title: string, steps: string[], result: string, access?: Task['access'], image?: string): Task =>
  ({ title, steps, result, access, image });

export const user = () => useAppStore.getState().currentUser;
export const group = () => usePermissions.getState().access?.groupCode;
export const allowed = (key: string, action = 'view') => canUseScreen(key, action);
export function visibleTask(path: string, { access }: Task) {
  if (!access) return true;
  if (typeof access === 'function') return access();
  const [key, action] = access.split('.');
  return action ? allowed(key, action) : canUsePath(path, key);
}
