// Workspace SSO access requests. Pure helpers: also imported by the frontend.
// A request is a locked FLEET account whose code starts with SSO_REQUEST_PREFIX. Approval gives it a regular
// code and activates it; rejection keeps it locked under SSO_REJECTED_PREFIX so a later sign-in is told so.

export const SSO_REQUEST_PREFIX = 'SSO-';
export const SSO_REJECTED_PREFIX = 'SSO-TUCHOI-';
/** Approved Workspace account with no employee record: identified by its Workspace email only. */
export const SSO_WORKSPACE_PREFIX = 'SSO-WS-';
export const SSO_ACCESS_REQUEST = 'SSO_ACCESS_REQUEST';
export const ssoRequestAlertKey = (userId: number) => `${SSO_ACCESS_REQUEST}:${userId}`;

export const isSsoRejected = (account: { code?: string | null }) => !!account.code?.startsWith(SSO_REJECTED_PREFIX);
export const isWorkspaceOnlyAccount = (account: { code?: string | null }) => !!account.code?.startsWith(SSO_WORKSPACE_PREFIX);
export const isPendingSsoRequest = (account: { code?: string | null; isActive?: boolean | null }) =>
  !account.isActive && !!account.code?.startsWith(SSO_REQUEST_PREFIX) && !isSsoRejected(account) && !isWorkspaceOnlyAccount(account);

/** Only Fleet administrators receive Workspace account requests. */
export function canHandleSsoRequests(actor?: { application?: string; role?: string; code?: string } | null) {
  return actor?.role === 'SUPER_ADMIN' && actor.application === 'FLEET' && !actor.code?.startsWith('QLTH-');
}
