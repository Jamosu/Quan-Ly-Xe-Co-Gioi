export function getStoredData<T>(key: string, defaultData: T): T {
  // Catalog rows are loaded from the API; browser caches may contain old demo records.
  if (key.startsWith('catalogs_')) return defaultData;
  try {
    const saved = localStorage.getItem(`thaco_agri_${key}`);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (err) {
    console.error(`Error reading ${key} from localStorage:`, err);
  }
  return defaultData;
}

export function setStoredData<T>(key: string, data: T): void {
  try {
    localStorage.setItem(`thaco_agri_${key}`, JSON.stringify(data));
  } catch (err) {
    console.error(`Error saving ${key} to localStorage:`, err);
  }
}


