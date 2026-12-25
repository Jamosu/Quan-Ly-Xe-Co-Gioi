import { apiClient } from '../../api/client';

// A non-secret preference only. The API requires the independent HttpOnly cookie.
const preference = 'fleet_remember_browser';

export function rememberedAccount() {
  try { return localStorage.getItem(preference); } catch { return null; }
}

export function rememberAccount(id?: number) {
  try {
    if (id) localStorage.setItem(preference, String(id));
    else localStorage.removeItem(preference);
  } catch { /* Disabled browser storage leaves the regular login available. */ }
}

export async function restoreAccount(workplaceToken?: string) {
  const id = rememberedAccount();
  if (!id) return null;
  try {
    const response = await apiClient.post('/auth/remembered', { workplaceToken }, { timeout: 8000 });
    const data = response.data?.data ?? response.data;
    if (data?.accessToken && String(data.user?.id) === id && rememberedAccount() === id) return data;
  } catch { /* Never retry a failed restore or infer an identity from a launch token. */ }
  return null;
}
