const checkIntervalMs = 30_000;
const interactionDelayMs = 10_000;
const attemptedUpdateKey = 'fleet.web.attempted-update';
const editorSelector = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

export function watchWebVersion() {
  const currentVersion = document.querySelector<HTMLMetaElement>('meta[name="fleet-web-version"]')?.content;
  if (!currentVersion) return;

  let lastInteraction = 0;
  let editedControl: Element | null = null;
  let checking = false;
  let attemptedUpdate = '';
  const recordInteraction = () => { lastInteraction = Date.now(); };
  const canReload = () =>
    document.visibilityState === 'visible' &&
    Date.now() - lastInteraction >= interactionDelayMs &&
    (!editedControl || document.activeElement !== editedControl) &&
    !document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]');

  const checkVersion = async () => {
    if (checking || !canReload()) return;
    checking = true;
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}fleet-web-version.json`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) return;
      const { version } = await response.json();
      if (typeof version !== 'string' || !/^[\da-f-]{36}$/i.test(version) || version === currentVersion || !canReload()) return;

      const update = `${currentVersion}:${version}`;
      if (update === attemptedUpdate) return;
      attemptedUpdate = update;
      try {
        if (sessionStorage.getItem(attemptedUpdateKey) === update) return;
        sessionStorage.setItem(attemptedUpdateKey, update);
      } catch {
        // Some browsers restrict storage. The current tab still tracks its attempt.
      }
      window.location.reload();
    } catch {
      // Keep the current page when the server is temporarily unavailable.
    } finally {
      checking = false;
    }
  };

  window.addEventListener('pointerdown', recordInteraction, { capture: true, passive: true });
  window.addEventListener('keydown', recordInteraction, { capture: true });
  window.addEventListener('input', event => {
    if (event.target instanceof Element && event.target.matches(editorSelector)) {
      editedControl = event.target;
      recordInteraction();
    }
  }, { capture: true });
  document.addEventListener('visibilitychange', checkVersion);
  window.setInterval(checkVersion, checkIntervalMs);
  void checkVersion();
}
