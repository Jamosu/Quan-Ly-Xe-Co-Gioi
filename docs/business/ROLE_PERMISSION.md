# Roles and permissions

| Capability | SUPER_ADMIN | DISPATCHER | FARM_MANAGER | DRIVER |
| --- | --- | --- | --- | --- |
| Manage users/catalog assignments | Yes | Limited/read by controller | Team-scoped where implemented | No |
| Create/approve/assign dispatch | Yes | Yes | Yes | No |
| Receive/start/complete dispatch | May act through privileged flows | No | May act through privileged flows | Yes |
| Manage fleet/team data | Yes | Read where controller allows | Scoped where implemented | No |
| Review work acceptance | Yes | Depends on work type/service | Depends on work type/service | No |

`WORKSHOP_MANAGER` and `FUEL_STOREKEEPER` have module-specific access. Confirm the exact controller and service before changing their behavior.

### Implemented behavior

`RolesGuard` grants `SUPER_ADMIN` universal role-list access. `FARM_MANAGER` is the manager account type used by `ManagementUnitManagerAssignment`; there is no separate `MANAGER` enum role.

The web login presents three operational personas. `admin` is the system administrator. The all-KLH management persona uses `SUPER_ADMIN` because it has the same read and write rights as the administrator; its `QLTH-` account code distinguishes the label shown in the UI. The mechanical/area manager persona uses `FARM_MANAGER` with explicit KLH and management-unit assignments and scopes. Drivers retain `DRIVER` and use the driver app, without a web quick-login button. These are four business personas backed by three existing RBAC roles; this change does not add a new database role.

Production has one public demonstration account for each of the three web personas. The quick-login buttons authenticate through the normal API and receive real JWTs. Individual area managers have separate accounts and random initial passwords; their credentials must be distributed privately. Production management units, depots, manager assignments, and user scopes were synchronized from the local source on 2026-09-23. Legacy production units with no references were deactivated to avoid duplicate active rows.

### Gap

Role authorization does not itself prove row-level unit isolation. Check `management-scope` utilities and the target service.

### Role 3: mechanical and area manager (2026-09-23)

**DOCUMENTED BEHAVIOR:** `FARM_MANAGER` has an explicit management-unit scope and manages drivers and vehicles only inside that scope. The vehicle-to-unit assignment page is reserved for system and all-KLH managers.

**IMPLEMENTED BEHAVIOR:** The public `quanly.kounmom` sample account is scoped to the active `CG-KM-CGTC-DP` team, which has vehicles and assigned drivers in both local and production databases. Fleet, driver list/profile, and manager dashboard queries use that management-unit scope. Active vehicle-to-driver assignments are included in driver visibility because production currently has no `DriverManagementAssignment` rows. The vehicle-to-unit assignment navigation and API are blocked for `FARM_MANAGER`.

**GAP:** Production driver management assignments have not yet been backfilled. The number of visible drivers can therefore differ between local and production even with the same team scope.

Some production driver personnel codes still imply Snoul or Nam Lao while their active assigned vehicles belong to Koun Mom. Driver list filters use the active vehicle's complex for these scoped records; the historical personnel code remains unchanged.

**RECOMMENDED CHANGE:** Backfill driver management assignments only after validating each driver's owning team against the actual active vehicle assignments; keep the scoped vehicle-assignment fallback until then.

## Workspace THACO single sign-on (2026-12-18)

### Implemented behavior

Workspace opens `/sso/{token}`. `POST /api/auth/sso` verifies the token with `SSO_JWT_KEY` (HS256; it must carry `exp`, or an `iat` no older than `SSO_MAX_AGE_SECONDS`) and reads the email from `SSO_EMAIL_CLAIM` (default `username`, fallback `email`). SSO only identifies the person: the account is the one Fleet account whose username or linked employee email equals that email, and the session is issued exactly as for a password login, so the employee software-role, driver and repair-staff rules and the Fleet permission group decide access. SSO never asks for the Fleet password. It is off while `SSO_JWT_KEY` is empty.

When no account matches, Fleet creates one only if the email matches exactly one employee record that is not resigned, merged or archived, has a KLH, and has no Fleet account yet. The account is `FARM_MANAGER`, username = email, linked to that employee, unit = the employee's KLH, **locked (`isActive = false`) with no permission group and no scope**, and an unusable random password. The creation is written to the operational audit log (`ACCOUNT_SSO_PENDING_CREATE`). The person sees "Tài khoản đang chờ phân quyền". An Admin opens Users, assigns a group and scope with the existing group-and-scope dialog (a group-less account defaults to the whole KLH scope; A04/A05 still need units), then activates the account. Other cases are refused with an explanation and create nothing.

Admins can also prepare an account before the first sign-in: in Users → Create account they type the person's Workspace email, which selects the one active employee (with a software role) carrying that email, choose the permission group and scope as usual, and tick **Chỉ đăng nhập qua SSO Workspace**. No password is entered; the backend stores an unusable random one (`ssoOnly`). Driver accounts cannot be SSO-only because the driver mobile app signs in with a password. The person then opens Fleet from Workspace and is signed in directly.

### Gap

A Fleet account cannot be linked to an employee record after creation, so a Workspace user without a matching employee email cannot get an account through SSO; the employee record (email, KLH) must be fixed first. Drivers and repair staff are not created through SSO: their accounts still need the dedicated creation flow.
