# Roles and permissions

## Phân công xí nghiệp và tài khoản Fleet

- DOCUMENTED BEHAVIOR — Trước đây chỉ Admin được quản lý tài khoản. A04 và A05 có thể có danh sách đơn vị riêng khi cấp tài khoản.
- GAP — Khi thay đổi nhân sự trong Cơ cấu đơn vị, danh sách cũ có thể thiếu xí nghiệp mới hoặc giữ quyền ở xí nghiệp cũ. Màn hình tài khoản cũng thiếu thao tác sửa cho tài xế.
- IMPLEMENTED BEHAVIOR — Chọn hồ sơ nhân viên khi tạo hoặc sửa tài khoản A04/A05. Có thể chọn nhân viên đã có vai trò hoặc xác nhận đổi vai trò từ tài khoản. Khi đổi vai trò, hệ thống kết thúc phân công không còn phù hợp và ghi nhật ký. Không tự tạo tài khoản khi phân công nhân viên.
- Tại Cơ cấu đơn vị, kiểm tra Nhân sự có vai trò rồi gắn Trưởng cơ giới (A04) hoặc Nhân sự kế hoạch (A05) vào Xí nghiệp / Đơn vị. Kế hoạch, giao việc, nhật ký, lô/thửa và xe, MMTB lấy các xí nghiệp đang hoạt động cùng KLH theo phân công hiện hành. Nhân viên phải còn làm việc, đúng vai trò và có nhóm đang hoạt động. Chưa phân công thì chưa có phạm vi xí nghiệp. Quyền thao tác vẫn theo nhóm. Nút Tạo nhật ký chờ tải danh sách đơn vị trước khi mở biểu mẫu để tự chọn đúng xí nghiệp khi chỉ có một đơn vị.
- Người dùng & Tài khoản cho sửa tên đăng nhập, họ tên, xí nghiệp tài xế và chuyển hai chiều giữa tài xế và nhóm nghiệp vụ đủ điều kiện. Giữ liên kết nhân viên và lịch sử công việc. Tài xế chỉ xem công việc được giao.
- RECOMMENDED CHANGE — Sau khi chuyển vai trò, kiểm tra phân công tại Cơ cấu đơn vị và kiểm tra cả xí nghiệp vừa giao lẫn xí nghiệp đã thôi phụ trách.

## Quyền đã cấp và phạm vi quản trị

- DOCUMENTED BEHAVIOR — Các quy tắc cũ giới hạn tạo nhu cầu ở A02/A03 và xử lý ở A04/A05.
- GAP — Quyền lưu cho A01–A05 từng bị loại khi tạo phiên. A06 được gán nhiều KLH khi tạo hoặc sửa tài khoản nhưng chỉ được một KLH khi duyệt Workspace.
- IMPLEMENTED BEHAVIOR — Giữ các quyền nhóm đã cấp về GPS, KMZ, cấu hình lấy và lưu dữ liệu GPS, quản trị người dùng và nhật ký của A03, nhu cầu xe và đồng hồ. Thay đổi cấu hình GPS toàn hệ thống vẫn có tác động toàn hệ thống. Không tự thêm quyền quản trị vào mẫu nhóm. A04/A05 chỉ xử lý nhu cầu trong đơn vị được giao theo quyền, không được chốt hoặc điều phối xe theo nhu cầu. Tài xế xem cảnh báo mở của chính mình trên Dashboard nếu có cả hai quyền xem cảnh báo.
- A06 giữ quyền theo nhóm và phạm vi từng tài khoản. Duyệt Workspace cấp KLH chính và các KLH đang hoạt động được chọn thêm. Admin hệ thống vẫn có toàn quyền. Hai menu GPS đã ẩn tiếp tục ẩn dù dữ liệu cũ có quyền xem.
- RECOMMENDED CHANGE — Khi thay đổi quyền nhóm, kiểm tra cả quyền hiệu lực, cấp đơn vị và các thao tác ngoài phạm vi.

## Kiểm tra quyền đọc Fleet

- DRIVER được đọc GET /dashboard/assets theo liên kết tài xế và công việc trong ngày do DashboardAssetsService lọc. Không cấp quyền xem báo cáo tổng hợp hay quản lý phân bổ.
- Cấu hình GPS chỉ mở tab Cảnh báo và gọi GET /alerts/rules khi có gpsRuleCatalog.view.
- Khi chưa cấu hình Tracksolid, lịch sử GPS trả providerUnavailable và các điểm đã lưu trong phạm vi xe, thiết bị và thời gian được phép. Vẫn áp dụng chính sách lưu trữ của từng máy chủ.

## Danh mục của A01

A01 chỉ được xem các danh mục đã cấp. Quyền nhóm và quyền cá nhân lưu trước đây không cho phép thay đổi dữ liệu danh mục. Giữ nguyên các phân hệ khác. Bảng tài khoản hiển thị tên đăng nhập và giữ email trong bộ lọc và chi tiết.

## Xóa tài khoản Fleet

Admin và A06 trong phạm vi được giao có thể xóa mềm tài khoản nhân sự đủ điều kiện. Không xóa chính mình, tài khoản quản trị, yêu cầu chờ duyệt hoặc tài khoản Điều phối. Xóa khóa đăng nhập, bỏ nhóm và ẩn tài khoản khỏi danh sách, giữ hồ sơ nhân viên và lịch sử. Tên đăng nhập vẫn được giữ. Ngưng hoạt động dùng cho trường hợp cần kích hoạt lại. Bấm biểu tượng mắt để xem chi tiết, có thể chọn và sao chép nội dung dòng.

## Cấp quyền tài khoản

A06 được tạo, sửa, đổi nhóm nghiệp vụ, ngưng hoạt động, kích hoạt lại và xóa mềm tài khoản khi cả tài khoản, nhân viên và các phạm vi hiện tại lẫn đích nằm trong KLH được giao. A06 không được tự sửa, quản lý tài khoản Admin hoặc A06 khác, hay cấp nhóm A06. Duyệt Workspace và sửa định nghĩa nhóm toàn hệ thống dành cho Admin. Phân vai nhân viên trong danh mục không thay đổi nhóm quyền đăng nhập.

## A06 quản trị theo KLH

- DOCUMENTED BEHAVIOR — Admin toàn hệ thống duyệt yêu cầu Workspace, kể cả yêu cầu chưa xác định KLH. A06 quản trị trong một hoặc nhiều KLH được cấp trực tiếp.
- IMPLEMENTED BEHAVIOR — Trước đây quyền lưu và danh sách API riêng giới hạn A06 ở các chức năng xe. Phiên đăng nhập và danh sách nhóm hiện dùng chung IT_GROUP_ACTIONS. Không đổi vai trò cơ sở thành SUPER_ADMIN.
- GAP — Cấu hình chung, sửa định nghĩa nhóm toàn hệ thống và khôi phục nhật ký chưa có ranh giới KLH. Những thao tác này dành cho Admin. Nhật ký A06 chỉ gồm hoạt động HTTP của tài khoản hiện nằm trọn trong phạm vi được giao.
- RECOMMENDED CHANGE — Quản lý A06 bằng trạng thái nhóm và phạm vi từng tài khoản. Không sửa từng quyền của A06. Khi cấp quyền, kiểm tra cả KLH hiện tại và đích. Quyền phụ trách đơn vị tự sinh không thay thế quyền KLH.

## A06 và dữ liệu Phân xe

A06 được xem dữ liệu phân bổ, thông báo giao nhận, lịch sử và nhu cầu theo quyền menu và phạm vi KLH đã cấp. Phân xe dùng danh mục loại xe và nơi tập kết thuộc KLH được cấp. A06 dùng các quyền đã cấp trong KLH phụ trách. Bộ 30 quyền gồm Workplace (1), xe và MMTB mua (7), thuê (7), đồng hồ (2), phân bổ (6), hai menu phân bổ (2) và nhu cầu xe (5). Cho phép ghi nhận đã ký, thu hồi và xác nhận giao nhận đúng bước, đúng đơn vị. Thay đồng hồ cần minh chứng. Duyệt phân bổ khác với duyệt nhu cầu xe, quyền duyệt nhu cầu không nằm trong bộ này. Giữ nguyên quyền Admin và giới hạn dữ liệu theo KLH.

## 19/12/2026 — Chọn quyền theo menu và ẩn hai mục GPS

- Trong Người dùng & Tài khoản, các thẻ nhóm lấy theo danh mục nhóm quyền và giữ nguyên thứ tự của danh mục. Mỗi thẻ đếm tài khoản được gán nhóm trong phạm vi đang xem. Tài xế chưa gán nhóm không được cộng vào nhóm DRIVER. Tài khoản chưa gán nhóm vẫn tra cứu được trong Tất cả. Khi chuyển nhóm, bảng trở về trang đầu.
- Khi Admin Fleet xem danh sách tài khoản hoặc nhóm quyền, các tài khoản quản trị Fleet được hiển thị và tính chung trong A06 – Quản trị hệ thống. Tài khoản quản trị được bảo vệ và chỉ có thể xem tại đây. Quyền hiệu lực của Admin vẫn theo vai trò hệ thống. Tài khoản A06 thông thường vẫn theo quyền nhóm và phạm vi đã cấp.
- Trong Quản trị hệ thống → Nhóm quyền & Nhân sự nhập liệu, tên và thứ tự menu lấy từ cùng cấu hình với thanh bên. Khi sửa nhóm, nút Chọn tất cả áp dụng cho phân hệ hoặc menu tương ứng, theo bộ lọc hiện tại và trong phạm vi được cấp. Hệ thống tự bật quyền Xem cần thiết. Có thể hoàn tác lần chọn hàng loạt vừa thực hiện trước khi lưu. Các quyền ngoài menu web được tách riêng và không có nút chọn hàng loạt.
- Tuân thủ nhập liệu là thẻ báo cáo trong Báo cáo → Hiệu quả, năng suất & nhu cầu. Thẻ theo dõi nhật ký xe đúng hạn, trễ hoặc còn thiếu. Tìm BC07 trong ma trận để lọc riêng thẻ này. Quyền `diaryCompliance` vẫn độc lập với `operationalReports`.
- Trong Công việc hằng ngày, Đợt & Lũy kế có dòng riêng hiển thị trạng thái theo quyền Xem của Kế hoạch đơn vị hoặc Giao công việc. Thay đổi một trong hai quyền nguồn sẽ cập nhật trạng thái. Dòng này không có công tắc riêng và không làm tăng số quyền khi chọn tất cả.
- Thanh bên và Hướng dẫn sử dụng ẩn Cảnh báo tốc độ & Vùng và Nhật ký mất kết nối cho mọi tài khoản, kể cả Admin Fleet. Hai mục tiếp tục được ẩn trong phân quyền nhóm và cá nhân. Giữ nguyên mã quyền đã lưu và quy tắc mở đường dẫn trực tiếp dành cho Admin Fleet.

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

Workplace opens `/sso/{token}`. Fleet removes the token from the address bar and exchanges it at `POST /api/auth/sso`. The frontend Nginx location for this page disables access logging and referrers. External proxies must also avoid recording launch URLs.

Set `SSO_JWT_ALGORITHM` in the root Compose environment. The server selects one verifier and never falls back to another algorithm on failure.

- HS256 is the default. Set `SSO_JWT_KEY` to the shared signing secret prescribed for the Fleet login token. An API bearer credential alone cannot establish this trust. Tokens require `exp` or an `iat` within `SSO_MAX_AGE_SECONDS` (default 600).
- Enable RS256 only once Workplace issues RS256 login tokens. Obtain its signing public key, issuer and Fleet audience through a trusted channel. Set `SSO_RS256_PUBLIC_KEY` to the RSA public key in SPKI PEM format (at least 2048 bits, literal `\n` accepted), `SSO_ISSUER` to the expected `iss` and `SSO_AUDIENCE` to the expected `aud`. Tokens must include `exp`. Fleet never needs the issuer's private key. Registering a Fleet public key for requests signed by Fleet does not authenticate a token issued by Workplace.

Expired tokens prompt a fresh launch. After successful verification Fleet reads `SSO_EMAIL_CLAIM` (default `username`, fallback `email`) and checks the matching account, activity, permission group and existing role rules. No automatic approval or password reset is performed.

#### Ghi nhớ trên máy cá nhân

- Đăng nhập lần đầu bằng email Workplace và mật khẩu Fleet, chọn **Ghi nhớ trên máy cá nhân**. Tùy chọn này mặc định tắt. Không chọn trên máy dùng chung. Đăng xuất Fleet để quên thiết bị. Đăng xuất riêng Workplace không thu hồi phiên Fleet.
- Trên thiết bị đã ghi nhớ, khi mở trang đăng nhập trực tiếp hoặc gặp `SSO_INVALID` hoặc `SSO_CONFIG`, giao diện có thể gọi `POST /api/auth/remembered`. Máy chủ xác thực bằng cookie HttpOnly riêng và tra cứu tài khoản qua bản băm mã thiết bị. Email trong mã Workplace chưa xác minh chỉ có thể chặn việc mở nhầm tài khoản. Không dùng email đó để chọn tài khoản hay cấp quyền. Mã SSO hợp lệ được ưu tiên và mở trực tiếp ứng dụng cho tài khoản đủ quyền ngay lần đầu. Nếu xác minh và khôi phục đều thất bại, giữ người dùng tại trang SSO và chỉ mở biểu mẫu Fleet khi người dùng chọn đăng nhập thủ công. Không tự khôi phục khi yêu cầu SSO đang chờ duyệt, bị từ chối, tài khoản ngừng hoạt động hoặc mã đã hết hạn.
- Phiên truy cập vẫn theo thời hạn JWT hiện có. Mỗi lần khôi phục thành công, hệ thống đổi mã thiết bị và gia hạn thêm 400 ngày tính từ lần khôi phục đó. Trình duyệt có thể xóa cookie sớm hơn. Dữ liệu trình duyệt bị xóa, đổi mật khẩu, cập nhật bản ghi tài khoản hoặc mất quyền có thể yêu cầu xác thực lại. Không lưu mật khẩu hay mã thiết bị trong localStorage.
- Dùng bảng `mobile_sessions` hiện có với tiền tố riêng `fleet-web:` cho bản băm tra cứu. Mã web không sử dụng được ở API làm mới phiên di động. Các lần khôi phục thành công ghi nhận hoạt động đăng nhập. Không thay đổi schema, thời hạn phiên ứng dụng di động hoặc thuật toán SSO.

When no account matches, the sign-in becomes an **access request**: a locked `FARM_MANAGER` account (username = email, code `SSO-…`, no permission group, no scope, unusable random password). If the email matches exactly one employee that is not resigned, merged or archived and has a KLH, the request is linked to it (unit = that KLH); otherwise it is unlinked and the Admin chooses the employee while approving. Drivers and repair staff are refused and keep their dedicated creation flow. The request is audited (`ACCOUNT_SSO_REQUEST_CREATE`) and raises a `SYSTEM` alert `SSO_ACCESS_REQUEST` that only account approvers see: the system administrator (not `QLTH-` accounts) and delegated administrators holding Users → `assign`. The person sees "Đã gửi yêu cầu cấp tài khoản".

Users & Accounts lists pending requests above the account table. **Approve** (`POST /permission-groups/accounts/:id/sso-approve`, permission Users/Groups `assign`) links the chosen employee when needed (active, with a software role, a valid email and a KLH, no other Fleet account), grants the group and area through the regular assignment rules (whole KLH of the employee, or specific areas/units; A04/A05 require a matching employee and inherit units from personnel assignments), gives the account a regular `INPUT-` code, activates it, resolves the alert and audits `ACCOUNT_SSO_REQUEST_APPROVE`. A06 grants group permissions for the whole KLH selected by the approver or supplied by the linked employee. It keeps the FARM_MANAGER role. Drivers and repair staff use Create account. For other eligible groups the employee record is **optional** (decision of 2026-12-18): without one the Admin chooses the KLH (and may correct the name), and the account is activated with code `SSO-WS-…`. Such a `FARM_MANAGER` account is the only non-Admin account exempt from the employee software-role check at sign-in; its permission group and granted area alone decide access. Every other account still needs an employee with a software role. **Reject** (`…/sso-reject`, optional reason) keeps the account locked under code `SSO-TUCHOI-…`, dismisses the alert and audits `ACCOUNT_SSO_REQUEST_REJECT`; a later Workspace sign-in is told the request was rejected.

### Mật khẩu Fleet cho tài khoản Workspace

- DOCUMENTED BEHAVIOR — Trước đây có thể tạo tài khoản chỉ dùng SSO. Khi duyệt yêu cầu, mật khẩu ngẫu nhiên của bản ghi chờ vẫn được giữ.
- GAP — Đăng nhập trực tiếp bằng email Workspace và mật khẩu Fleet chưa được cấp sẽ bị từ chối.
- IMPLEMENTED BEHAVIOR — Khi tạo tài khoản qua Người dùng & Tài khoản hoặc duyệt Workspace, có thể nhập mật khẩu Fleet riêng từ 6 đến 128 ký tự. Nếu bỏ trống, giao diện gửi useInitialPassword và backend dùng FLEET_INITIAL_PASSWORD trong cấu hình riêng của máy chủ. Khi gỡ cấu hình, phải nhập mật khẩu riêng. Tùy chọn này chỉ áp dụng lúc cấp tài khoản. Đăng nhập luôn xác thực bằng mật khẩu đã lưu của từng tài khoản hoặc phiên SSO hợp lệ. Đã bỏ tùy chọn ssoOnly. Mật khẩu được băm bằng bcrypt. Bản ghi chờ vẫn bị khóa, chỉ kích hoạt cùng mật khẩu mới khi Admin duyệt. Không thay đổi xác thực SSO hoặc đặt lại mật khẩu hàng loạt.
- RECOMMENDED CHANGE — Đối với tài khoản đã cấp trước đây, Admin có thể mở Người dùng & Tài khoản, chọn Xem tài khoản và đặt mật khẩu Fleet riêng. Không dùng mật khẩu Workspace hay chia sẻ một mật khẩu giữa các tài khoản.

### Gap

DOCUMENTED BEHAVIOR: Fleet accounts other than the independent Admin belong to an HRM employee with a software role. IMPLEMENTED BEHAVIOR: Workspace accounts approved without an employee record (`SSO-WS-…`) sign in on their permission group and area only. Features that read the account's employee (A05 planner unit, mechanical reviewer, unit personnel, employee name/email in lists) see nothing for them. RECOMMENDED CHANGE: link those accounts to an employee once the HRM record exists. The account editor can link an unlinked employee when selecting DRIVER, A04 or A05. An existing employee link cannot be reassigned. Drivers and repair staff are not created through SSO. Delegated administrators whose own scope is limited to units see access requests in Users & Accounts but not in the alert bell.

## Accounts independent of the employee catalog (2026-12-18)

- DOCUMENTED BEHAVIOR: the product owner asked to drop the employee catalog as the source of web accounts and to stop HRM synchronisation.
- IMPLEMENTED BEHAVIOR: the Admin creates a web account by typing a username or Workspace email, a full name, a Fleet password, the permission group and the KLH/area. Sign-in (password or SSO) no longer requires a linked employee record or a software role; a linked record that is resigned, merged or archived still blocks it. Repair staff keep their group/role/single-KLH rule. Workspace approval requires a Fleet password, a group, and an eligible scope. A04 and A05 also require a matching employee.
- Driver accounts are unchanged: they are still chosen from the driver record and use a password.
- HRM: the sync endpoints (`EmployeeHrmController`) are removed and the Personnel page no longer shows the Company/Department/Title tabs, the sync button or the HRM switches. Employee/driver records and tables are kept for vehicle assignment, drivers and logs; no migration.
- GAP: `employee-hrm.service.ts` and related plan/source files remain as unused code; HRM-disabled company/department/title flags no longer hide employees in the Personnel list.
- RECOMMENDED CHANGE: delete the unused HRM service and settings once the team confirms HRM will not return.
