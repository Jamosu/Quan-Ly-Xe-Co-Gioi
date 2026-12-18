import { useEffect, useState } from 'react';
import { catalogsApi } from '../api/catalogsApi';
import type { CatalogItem } from '../data/catalogData';
import { useAppStore } from '../store/useAppStore';

export function useScopeCatalog(type: 'COMPLEX' | 'REGION', enabled = true) {
  const userId = useAppStore(state => state.currentUser?.id);
  const [catalog, setCatalog] = useState<{ userId: typeof userId; items: CatalogItem[] }>();

  useEffect(() => {
    if (!enabled) return;
    let request = 0;
    const load = async () => {
      const revision = ++request;
      try {
        const rows = await catalogsApi.getScopeCatalog(type);
        if (revision === request) setCatalog({ userId, items: rows.filter(row => row.code && row.status === 'HOAT_DONG' && !row.metadataJson?.retiredBy) });
      } catch {
        // Keep the last successful response for this session.
      }
    };
    void load();
    window.addEventListener('thaco_refresh_current_page', load);
    window.addEventListener('thaco_fleet_catalog_changed', load);
    window.addEventListener('storage', load);
    return () => {
      request++;
      window.removeEventListener('thaco_refresh_current_page', load);
      window.removeEventListener('thaco_fleet_catalog_changed', load);
      window.removeEventListener('storage', load);
    };
  }, [type, userId, enabled]);

  return enabled && catalog?.userId === userId ? catalog?.items : undefined;
}
