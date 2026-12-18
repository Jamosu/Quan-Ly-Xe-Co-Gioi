import { headerViewScope } from './header-view-scope';

// Call only after authorization. Never keep completed reads, including failures.
export class PendingReads<T> {
  private readonly active = new Map<string, Promise<T>>();

  run(parameters: unknown[], load: () => Promise<T>): Promise<T> {
    const header = headerViewScope.getStore();
    const key = JSON.stringify([header?.complexCode, header?.regionCode, header?.unitId, parameters]);
    const current = this.active.get(key);
    if (current) return current;
    const work = load().finally(() => this.active.delete(key));
    this.active.set(key, work);
    return work;
  }
}
