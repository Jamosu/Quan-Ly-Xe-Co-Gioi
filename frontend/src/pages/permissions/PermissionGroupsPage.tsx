import { limitGroup } from '../../../../backend/src/permissions/group-policy';
import type { PermissionMap as FleetGrants } from '../../../../backend/src/permissions/permission-catalog';
import { permissionMenu } from './permissionMenu';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { AccountEmployee, AccountEmployeeSelect, accountEmployeeEnterpriseId } from '../../components/permissions/AccountEmployeeSelect';
import { SelectText } from '../../components/common/SelectText';
import { ManagementUnitTree } from '../../components/permissions/ManagementUnitTree';
import { ComplexScopePicker } from '../../components/permissions/ComplexScopePicker';
import { canAssignFleetGroup, showsDailyWorkMenu, GPS_KMZ_UPLOAD, isGpsKmzUploadGroup, isMechanicalRoleDelegator, isWorkLocationLead, IT_GROUP, REPAIR_STAFF_GROUP, MECHANICAL_PERSONNEL_ROLES, allowsVehicleRequestAction, usesFixedUnitScope } from '../../../../backend/src/permissions/permission-catalog';
import { useEffect, useState } from "react";
import { Plus, Power, UserPlus } from "lucide-react";
import { apiClient } from "../../api/client";
import { useAppStore } from "../../store/useAppStore";
import { canUseScreen, usePermissions } from "../../store/usePermissions";
import { isCatalogAdmin } from "../../config/fleetCatalogs";
import { Button } from "../../components/common/Button";
import { Modal } from "../../components/common/Modal";
import { DataTable, Column } from "../../components/data-display/DataTable";
import { AuditUserPopover } from "../../components/common/AuditUserPopover";
import { TableRowActions } from "../../components/common/TableRowActions";
import {
  driverManagementApi,
  DriverManagementUnit,
  isRegionalManagementUnit,
} from "../../api/driverManagementApi";
import { writeExcelRows } from "../../utils/excelFile";

interface Group {
  id: number;
  code: string;
  name: string;
  description?: string;
  isActive: boolean;
  permissions: Record<string, string[]>;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  _count: { users: number };
}
interface Enterprise { id: string; code: string; name: string; complexCode: string }
interface Account {
  unit?: string;
  enterpriseId?: string | null;
  enterprise?: { name: string } | null;
  id: number;
  role?: string;
  username: string;
  fullName: string;
  isActive: boolean;
  createdAt: string;
  permissionGroupId: number | null;
  permissionGroup?: { name: string };
  employeeRecord?: AccountEmployee | null;
  driverManagementScopes: {
    complexCode: string;
    managementUnitId: number | null;
  }[];
}
const blank = {
  code: "",
  name: "",
  description: "",
  isActive: true,
  permissions: {} as Record<string, string[]>,
};
const input = "w-full rounded-lg border border-slate-200 px-3 py-2 text-sm";
const message = (e: any) =>
  String(e?.response?.data?.message || "Không lưu được. Vui lòng thử lại.");
export function PermissionGroupsPage() {
  const admin = isCatalogAdmin(useAppStore((s) => s.currentUser));
  const allowed = (action: string) => admin || canUseScreen('menuAdminGroups', action);
  const canCreateAccount = admin || canUseScreen('menuAdminUsers', 'create');
  const canAssign = allowed('assign') || canUseScreen('menuAdminUsers', 'assign');
  const canView = allowed('view');
  const complexes = (useScopeCatalog('COMPLEX', canView) || []).map(row => [row.code, row.name] as const);
  const access = usePermissions((s) => s.access);
  const [groups, setGroups] = useState<Group[]>([]),
    [accounts, setAccounts] = useState<Account[]>([]),
    [units, setUnits] = useState<DriverManagementUnit[]>([]);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [modalError, setModalError] = useState("");
  const [enterprises, setEnterprises] = useState<Enterprise[]>([]);
  const [assignedEnterprise, setAssignedEnterprise] = useState('');
  const [assignedUnits, setAssignedUnits] = useState<number[]>([]);
  const [assignedComplexes, setAssignedComplexes] = useState<string[]>([]);
  const [scopeLevel, setScopeLevel] = useState<'UNIT' | 'REGION'>('UNIT');
  const [tab, setTab] = useState<"groups" | "accounts">("groups");
  const [status, setStatus] = useState("ALL"),
    [fromDate, setFromDate] = useState(""),
    [toDate, setToDate] = useState("");
  const [edit, setEdit] = useState<{ id?: number; readOnly?: boolean;
    personal?: { id: number; groupId: number; revision: number; inherited: Record<string, string[]> } } | null>(
      null,
    ),
    [form, setForm] = useState(blank);
  const [module, setModule] = useState("ALL");
  const [permissionSearch, setPermissionSearch] = useState('');
  const [selectedAccountEmployee, setSelectedAccountEmployee] = useState<AccountEmployee | null>(null);
  const [accountForm, setAccountForm] = useState<{
    enterpriseId?: string;
    employeeRecordId?: number;
    role?: 'FARM_MANAGER'|'WORKSHOP_MANAGER';
    username: string;
    fullName: string;
    password: string;
    groupId: number;
    complexes: string[];
    managementUnitIds: number[];
  } | null>(null);
  const [assign, setAssign] = useState<Account | null>(null),
    [groupId, setGroupId] = useState(0);
  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [g, a, u, enterprises] = await Promise.all([
        apiClient.get("/permission-groups"),
        apiClient.get("/permission-groups/accounts"),
        driverManagementApi.getUnits({ status: "ACTIVE" }),
        apiClient.get("/permission-groups/enterprises"),
      ]);
      setGroups(g.data.data);
      setAccounts(a.data.data);
      setUnits(u);
      setEnterprises(enterprises.data.data);
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (canView) void load();
  }, [canView]);
  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener("thaco_refresh_current_page", refresh);
    return () =>
      window.removeEventListener("thaco_refresh_current_page", refresh);
  }, []);
  const open = (group?: Group, readOnly = false) => {
    setEdit({ id: group?.id, readOnly });
    setForm(
      group
        ? {
            code: group.code,
            name: group.name,
            description: group.description || "",
            isActive: group.isActive,
            permissions: {
              ...structuredClone(group.permissions),
              ...(group.permissions.vehicleRequests && {
                vehicleRequests: group.permissions.vehicleRequests.filter(action => allowsVehicleRequestAction(group.code, action)),
              }),
            },
          }
        : blank,
    );
    setModule("ALL");
    setPermissionSearch('');
    setModalError("");
  };
  const openPersonal = async (account: Account) => {
    setBusy(true);
    try {
      const response = await apiClient.get('/permission-groups/accounts/' + account.id + '/permissions');
      const { code, permissions, inherited, revision, groupId } = response.data.data;
      setForm({ ...blank, code, name: account.fullName, permissions });
      setEdit({ personal: { id: account.id, groupId, revision, inherited } });
      setModule('ALL');
      setPermissionSearch('');
      setModalError('');
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!edit || edit.readOnly) return;
    setBusy(true);
    setModalError("");
    try {
      if (edit.personal) {
        const { id, revision, groupId } = edit.personal;
        const { inherited } = edit.personal;
        const permissions: Record<string, string[]> = {};
        for (const [key, actions] of Object.entries(form.permissions)) {
          if (!actions.some(action => !inherited[key]?.includes(action))) continue;
          permissions[key] = actions;
          let parent = access?.screens.find(screen => screen.key === key)?.parent;
          while (parent) {
            permissions[parent] ??= ['view'];
            parent = access?.screens.find(screen => screen.key === parent)?.parent;
          }
        }
        await apiClient.patch('/permission-groups/accounts/' + id + '/permissions', { permissions, revision, groupId });
      } else if (edit.id) await apiClient.patch(`/permission-groups/${edit.id}`, form);
      else await apiClient.post("/permission-groups", form);
      setEdit(null);
      await load();
    } catch (e) {
      setModalError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (group: Group) => {
    if (!window.confirm(`Xóa nhóm quyền ${group.name}?`)) return;
    setBusy(true);
    try {
      await apiClient.delete(`/permission-groups/${group.id}`);
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const changeGroupStatus = async (group: Group, action: string) => {
    if (!window.confirm(`${action} ${group.name}?`)) return;
    setBusy(true);
    try {
      await apiClient.patch(`/permission-groups/${group.id}`, {
        isActive: !group.isActive,
      });
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const toggle = (key: string, action: string, checked: boolean) =>
    setForm((f) => {
      const next = new Set(f.permissions[key] || []);
      if (checked) {
        next.add("view");
        next.add(action);
      } else if (action === "view") next.clear();
      else next.delete(action);
      const permissions = { ...f.permissions, [key]: [...next] };
      let parent = access?.screens.find(screen => screen.key === key)?.parent;
      while (checked && parent) {
        permissions[parent] = [...new Set([...(permissions[parent] || []), 'view'])];
        parent = access?.screens.find(screen => screen.key === parent)?.parent;
      }
      if (!checked && action === 'view') for (const screen of access?.screens || []) {
        if (screen.parent === key || screen.parent && access?.screens.find(s => s.key === screen.parent)?.parent === key)
          permissions[screen.key] = [];
      }
      return { ...f, permissions };
    });
  const columns: Column<Group>[] = [
    {
      key: "code",
      title: "Mã nhóm",
      render: (r) => <span className="font-mono text-xs">{r.code}</span>,
    },
    {
      key: "name",
      title: "Tên nhóm quyền",
      render: (r) => (
        <div>
          <b>{r.name}</b>
          <p className="text-xs text-slate-500">{r._count.users} tài khoản</p>
        </div>
      ),
    },
    {
      key: "status",
      title: "Trạng thái",
      render: (r) => (
        <span
          className={`rounded-full px-3 py-1 text-xs ${r.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}
        >
          {r.isActive ? "Hoạt động" : "Ngưng hoạt động"}
        </span>
      ),
    },
    {
      key: "user",
      title: "User",
      align: "center",
      render: (r) => (
        <AuditUserPopover
          createdDate={r.createdAt}
          createdUser={r.createdBy}
          updatedDate={r.updatedAt}
          updatedUser={r.updatedBy}
          title={r.name}
        />
      ),
    },
    {
      key: "actions",
      title: "Tác vụ",
      align: "center",
      render: (r) => {
        const statusAction = r.isActive
          ? "Ngưng hoạt động nhóm quyền"
          : "Kích hoạt nhóm quyền";
        return (
          <div className="flex flex-wrap items-center justify-center gap-1">
            <TableRowActions
              onView={() => open(r, true)}
              onEdit={allowed('edit') ? () => open(r) : undefined}
              disabledEdit={busy}
              requireAdminToDelete={false}
              onDelete={allowed('delete') ? () => void remove(r) : undefined}
              disabledDelete={!!r._count.users || busy}
            />
            {allowed('status') && <button
              type="button"
              title={statusAction}
              aria-label={statusAction}
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                void changeGroupStatus(r, statusAction);
              }}
              className="rounded p-1 text-amber-700 hover:bg-amber-50 disabled:opacity-30"
            >
              <Power size={14} />
            </button>}
          </div>
        );
      },
    },
  ];
  const accountColumns: Column<Account>[] = [
    {
      key: "username",
      title: "Tài khoản",
      render: (r) => (
        <div>
          <b>{r.fullName}</b>
          <p className="text-xs">{r.username}</p>
        </div>
      ),
    },
    {
      key: "group",
      title: "Nhóm quyền",
      render: (r) => r.permissionGroup?.name || "Theo vai trò hiện hữu",
    },
    {
      key: "scope",
      title: "Phạm vi",
      render: (r) => (
        <span className="text-xs">
          {r.enterprise?.name && <span className="block font-semibold">Xí nghiệp: {r.enterprise.name}</span>}
          <span className="block text-slate-500">Cơ giới / phạm vi xe:</span>
          {r.driverManagementScopes
            .map(
              (s) =>
                `${complexes.find((c) => c[0] === s.complexCode)?.[1] || s.complexCode}${s.managementUnitId ? ` / ${units.find((u) => u.id === s.managementUnitId)?.name || s.managementUnitId}` : " / Toàn KLH"}`,
            )
            .join("; ") || "Chưa cấp phạm vi"}
        </span>
      ),
    },
    {
      key: "status",
      title: "Trạng thái",
      render: (r) => (
        <span
          className={`rounded-full px-3 py-1 text-xs ${r.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}
        >
          {r.isActive ? "Hoạt động" : "Ngưng hoạt động"}
        </span>
      ),
    },
    {
      key: "user",
      title: "User",
      render: (r) => (
        <AuditUserPopover
          createdDate={r.createdAt}
          createdUser="Chưa ghi nhận"
          updatedDate="Chưa ghi nhận"
          updatedUser="Chưa ghi nhận"
          title={r.username}
        />
      ),
    },
    {
      key: "actions",
      title: "Tác vụ",
      render: (r) => (
        <div className="flex flex-wrap justify-center gap-1">
        {allowed('individual') && <Button size="sm" variant="outline" disabled={busy || !r.permissionGroupId}
          onClick={() => void openPersonal(r)}>Quyền cá nhân</Button>}
        {canAssign && <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setAssign(r); setAssignedEnterprise(r.enterpriseId || '');
            setAssignedUnits(r.driverManagementScopes.flatMap(scope => scope.managementUnitId ?? []));
            setAssignedComplexes([...new Set(r.driverManagementScopes.filter(scope => !scope.managementUnitId).map(scope => scope.complexCode))]);
            setGroupId(r.permissionGroupId || 0);
            setModalError("");
          }}
        >
          Gán nhóm
        </Button>}
        </div>
      ),
    },
  ];
  if (!canView) return <p role="alert">Bạn chưa được cấp quyền xem nhóm quyền.</p>;
  const scopedActions = access?.scopedGroupActions?.[form.code];
  const assignedGroupCode = groups.find(group => group.id === groupId)?.code;
  const itAssign = assignedGroupCode === IT_GROUP;
  const repairAssign = assignedGroupCode === REPAIR_STAFF_GROUP;
  const createGroupCode = groups.find(group => group.id === accountForm?.groupId)?.code;
  const itCreate = createGroupCode === IT_GROUP;
  const repairCreate = createGroupCode === REPAIR_STAFF_GROUP;
  const plannerCreate = groups.find(group => group.id === accountForm?.groupId)?.code === 'A05';
  const regionalCreate = groups.find(group => group.id === accountForm?.groupId)?.code === 'A04' && scopeLevel === 'REGION';
  const accountEmployee = selectedAccountEmployee?.id === accountForm?.employeeRecordId ? selectedAccountEmployee : null;
  const createEnterpriseId = itCreate || repairCreate || regionalCreate || accountForm?.role === 'WORKSHOP_MANAGER' ? '' : accountForm?.enterpriseId ??
    (accountEmployee?.complex && accountForm?.complexes.includes(accountEmployee.complex) ? accountEmployeeEnterpriseId(accountEmployee, enterprises) : '');
  const fixedAssignedScope = usesFixedUnitScope(assignedGroupCode);
  const assignedComplex = enterprises.find(row => row.id === assignedEnterprise)?.complexCode;
  const currentAssignedGroupCode = groups.find(group => group.id === assign?.permissionGroupId)?.code;
  const screens = permissionMenu(access?.screens || []).flatMap(screen => {
    if (edit?.personal) {
      const grants = limitGroup(form.code, { [screen.key]: screen.actions } as FleetGrants, edit.personal.inherited as FleetGrants);
      return [{ ...screen, actions: screen.actions.filter(action => (grants[screen.key] as string[]).includes(action)) }];
    }
    if (screen.key === 'vehicleRequests') screen = { ...screen, actions: screen.actions.filter(action => allowsVehicleRequestAction(form.code, action)) };
    if (admin) return [screen];
    if (screen.administrative && !['DRIVER', REPAIR_STAFF_GROUP].includes(form.code)) return [screen];
    if (screen.key === GPS_KMZ_UPLOAD && !isGpsKmzUploadGroup(form.code)) return [{ ...screen, actions: [] as string[], operationNote: 'Thêm KMZ áp dụng cho Admin, A02 và A03.' }];
    if (screen.key === MECHANICAL_PERSONNEL_ROLES && !isMechanicalRoleDelegator(form.code)) return [{ ...screen, actions: [] as string[], operationNote: 'Phân vai trò cơ giới theo phạm vi áp dụng cho A02 đến A05.' }];
    if (form.code === 'A05' && ['dailyReports', 'vehicleDayReports'].includes(screen.key)) return [{ ...screen, actions: ['view', 'create', 'edit'] }];
    const actions = screen.actions.filter(action =>
      !(screen.key === 'workLocationProposals' && action === 'approve' && !isWorkLocationLead(form.code)) &&
      !(screen.key === 'workAssignments' && action === 'confirm' && !usesFixedUnitScope(form.code)));
    if (!scopedActions) return [{ ...screen, actions }];
    const allowed = scopedActions[screen.key];
    return allowed ? [{ ...screen, actions: actions.filter(action => allowed.includes(action)) }] : [{ ...screen, actions: [] as string[], operationNote: screen.operationNote || 'Ngoài phạm vi của nhóm này.' }];
  });
  const screenByKey = new Map(screens.map(screen => [screen.key, screen]));
  const actionEntries = Object.entries(access?.actions || {}).filter(([action]) => !scopedActions || screens.some(screen => screen.actions.includes(action)));
  const permissionTerm = permissionSearch.trim().toLocaleLowerCase('vi-VN');
  const visibleScreens = screens.filter(screen => (module === 'ALL' || screen.group === module)
    && (!permissionTerm || [
      screen.name, screen.group, screen.operationNote, screen.adminOnly ? 'Chỉ Admin hệ thống' : undefined,
      ...screen.actions.flatMap(action => [access?.actions[action], screen.actionLabels?.[action]]),
    ].some(label => label?.toLocaleLowerCase('vi-VN').includes(permissionTerm))));
  return (
    <div className="space-y-5">
      <h1 className="sr-only">Nhóm quyền & Nhân sự nhập liệu</h1>
      <div role="tablist" className="flex w-fit flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xs">
        <Button
          role="tab"
          aria-selected={tab === "groups"}
          variant={tab === "groups" ? "primary" : "outline"}
          onClick={() => setTab("groups")}
        >
          Danh mục nhóm quyền
        </Button>
        <Button
          role="tab"
          aria-selected={tab === "accounts"}
          variant={tab === "accounts" ? "primary" : "outline"}
          onClick={() => setTab("accounts")}
        >
          Tài khoản & Nhóm quyền
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {tab === "groups" ? (
        <DataTable
        filterControls={<>
          <label className="text-xs">
            Trạng thái
            <SelectText
              className={input}
              value={status}
              onChange={value => setStatus(value)}
            >
              <option value="ALL">Tất cả</option>
              <option value="ACTIVE">Hoạt động</option>
              <option value="INACTIVE">Ngưng hoạt động</option>
            </SelectText>
          </label>
          <label className="text-xs">
            Tạo từ ngày
            <input
              type="date"
              className={input}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </label>
          <label className="text-xs">
            Đến ngày
            <input
              type="date"
              className={input}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </label>
        </>}
        actions={<div className="flex gap-2">
          {canCreateAccount && <Button
            variant="outline"
            icon={<UserPlus size={16} />}
            onClick={() => {
              setScopeLevel('UNIT');
              setAccountForm({
                username: "",
                fullName: "",
                password: "Thaco@123",
                groupId: 0,
                complexes: [],
                managementUnitIds: [],
              });
              setModalError("");
            }}
          >
            Tạo tài khoản nhập liệu
          </Button>}
          {allowed('create') && <Button icon={<Plus size={16} />} onClick={() => open()}>Tạo nhóm quyền</Button>}
        </div>}
        filterCount={Number(status !== 'ALL') + Number(!!fromDate) + Number(!!toDate)} onResetFilters={() => { setStatus('ALL'); setFromDate(''); setToDate(''); }}

          columns={columns}
          data={groups.filter(
            (g) =>
              (status === "ALL" || g.isActive === (status === "ACTIVE")) &&
              (!fromDate ||
                new Date(g.createdAt) >=
                  new Date(`${fromDate}T00:00:00+07:00`)) &&
              (!toDate ||
                new Date(g.createdAt) <=
                  new Date(`${toDate}T23:59:59.999+07:00`)),
          )}
          isLoading={loading}
          useGlobalFilters={false}
          searchKeys={["code", "name"]}
          searchPlaceholder="Tìm mã hoặc tên nhóm quyền…"
          showExport={allowed('export')}
          onExport={(rows) =>
            writeExcelRows(
              rows.map((g) => ({
                ID: g.id,
                "Mã nhóm": g.code,
                "Tên nhóm": g.name,
                "Trạng thái": g.isActive ? "Hoạt động" : "Ngưng hoạt động",
                "Người tạo": g.createdBy,
                "Ngày tạo": g.createdAt,
                "Người sửa": g.updatedBy,
                "Ngày sửa": g.updatedAt,
                "Số tài khoản": g._count.users,
              })),
              "Danh_muc_nhom_quyen.xlsx",
            )
          }
          onRowClick={(r) => open(r, true)}
        />
      ) : (
        <DataTable
          actions={<div className="flex gap-2">
          {canCreateAccount && <Button
            variant="outline"
            icon={<UserPlus size={16} />}
            onClick={() => {
              setScopeLevel('UNIT');
              setAccountForm({
                username: "",
                fullName: "",
                password: "Thaco@123",
                groupId: 0,
                complexes: [],
                managementUnitIds: [],
              });
              setModalError("");
            }}
          >
            Tạo tài khoản nhập liệu
          </Button>}
          {allowed('create') && <Button icon={<Plus size={16} />} onClick={() => open()}>Tạo nhóm quyền</Button>}
        </div>}
          columns={accountColumns}
          data={accounts}
          isLoading={loading}
          useGlobalFilters={false}
          searchKeys={["username", "fullName"]}
          searchPlaceholder="Tìm nhân sự hoặc tài khoản…"
          showExport={false}
        />
      )}
      {edit && (
        <Modal
          isOpen
          size="3xl"
          title={
            edit.personal ? 'Quyền cá nhân · ' + form.name : edit.readOnly
              ? "Chi tiết nhóm quyền"
              : edit.id
                ? "Sửa nhóm quyền"
                : "Tạo nhóm quyền"
          }
          onClose={() => {
            if (!busy) setEdit(null);
          }}
          footer={!edit.readOnly ? <>
            <Button type="button" variant="outline" onClick={() => setEdit(null)} disabled={busy}>Đóng</Button>
            <Button type="submit" form="permission-group-form" disabled={busy}>{edit.personal ? 'Lưu quyền cá nhân' : 'Lưu nhóm quyền'}</Button>
          </> : undefined}
        >
          <form id="permission-group-form" onSubmit={save} className="space-y-4">
            <fieldset disabled={busy || edit.readOnly} className="space-y-4">
              {edit.personal ? <p className="text-sm text-slate-600">Nhóm {form.code}. Các ô đã chọn từ nhóm được khóa. Chọn thêm quyền riêng cho tài khoản này.</p> : <>
              <div className="grid gap-4 md:grid-cols-3">
                <label className="text-sm">
                  Mã nhóm
                  <input
                    aria-label="Mã nhóm"
                    required
                    readOnly={Boolean(edit.id && scopedActions)}
                    pattern="[A-Z0-9_\-]{2,60}"
                    className={input}
                    value={form.code}
                    onChange={(e) =>
                      setForm({ ...form, code: e.target.value.toUpperCase() })
                    }
                  />
                </label>
                <label className="text-sm">
                  Tên nhóm quyền
                  <input
                    aria-label="Tên nhóm quyền"
                    required
                    maxLength={191}
                    className={input}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    disabled={!!edit.id && !allowed('status')}
                    checked={form.isActive}
                    onChange={(e) =>
                      setForm({ ...form, isActive: e.target.checked })
                    }
                  />
                  Hoạt động
                </label>
              </div>
              <label className="block text-sm">
                Diễn giải
                <textarea
                  className={input}
                  maxLength={2000}
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                />
              </label>
              </>}
              <div className="sticky top-0 z-10 grid gap-3 border-b border-slate-200 bg-white py-3 sm:grid-cols-2">
              <label className="block text-sm font-medium">
                Lọc phân hệ
                <SelectText
                  className={input}
                  value={module}
                  onChange={value => setModule(value)}
                >
                  <option value="ALL">Tất cả phân hệ</option>
                  {[...new Set(screens.map((s) => s.group))].map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </SelectText>
              </label>
              <label className="block text-sm font-medium">
                Tìm menu hoặc thao tác
                <input aria-label="Tìm menu hoặc thao tác" className={input} value={permissionSearch}
                  onChange={event => setPermissionSearch(event.target.value)} />
              </label>
              </div>
              <p className="text-xs text-slate-600">Bật thao tác sẽ tự bật quyền Xem cần thiết. Tắt Xem sẽ bỏ các thao tác và menu con. Phạm vi dữ liệu và điều kiện nghiệp vụ vẫn áp dụng khi sử dụng.</p>
              <div className="space-y-2">
                {!visibleScreens.length && <p role="status" className="text-sm text-slate-600">Không tìm thấy menu hoặc thao tác phù hợp.</p>}
                {[...new Set(visibleScreens.map(screen => screen.group))].map(group => {
                  const groupScreens = visibleScreens.filter(screen => screen.group === group);
                  const selectable = groupScreens.filter(screen => screen.actions.includes('view'));
                  const selected = selectable.filter(screen => form.permissions[screen.key]?.includes('view') || edit.personal?.inherited[screen.key]?.includes('view')).length;
                  return <details key={group} open={group === 'Dashboard' || group === screenByKey.get('workplace')?.group || module === group || !!permissionTerm || visibleScreens.length <= 3} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <summary className="cursor-pointer py-1 text-sm font-semibold">
                      {group} {selectable.length > 0 && <span className="ml-2 font-normal text-slate-600">{selected}/{selectable.length} quyền Xem đã bật</span>}
                    </summary>
                    {group === 'Công việc hằng ngày' && !showsDailyWorkMenu(form.code) && (
                      <p className="my-2 text-sm text-slate-600">A01 không thấy mục này trên thanh bên và không nhận thông báo công việc hằng ngày. Quyền xem báo cáo và truy cập trực tiếp vẫn áp dụng.</p>
                    )}
                    {!edit.personal && selectable.length > 1 && <details className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
                      <summary className="cursor-pointer text-sm font-medium">Chọn theo thao tác trong phân hệ</summary>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {actionEntries.map(([action, label]) => {
                          const eligible = groupScreens.filter(screen => screen.actions.includes(action) && (admin || canUseScreen(screen.key, action)));
                          return eligible.length > 0 && <label key={action} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs">
                            <input type="checkbox" aria-label={group + ': Chọn tất cả ' + label}
                              checked={eligible.every(screen => form.permissions[screen.key]?.includes(action))}
                              onChange={event => eligible.forEach(screen => toggle(screen.key, action, event.target.checked))} />
                            {label}
                          </label>;
                        })}
                      </div>
                    </details>}
                    <div className="mt-2 divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
                      {groupScreens.map(screen => <fieldset key={screen.key} className="grid min-w-0 gap-3 p-3 md:grid-cols-[32%_1fr]">
                        <div className="space-y-1">
                        <h3 className="break-words text-sm font-semibold">{screen.name}</h3>

                        {!screen.adminOnly && screen.parent && <p className="text-xs text-slate-600">Kèm quyền Xem của {screenByKey.get(screen.parent)?.name || 'phân hệ'}</p>}
                        {screen.operationNote && <p className="text-xs text-slate-600">{screen.operationNote}</p>}
                        </div>
                        {screen.actions.length > 0 && <div className="flex flex-wrap content-start gap-2">
                          {actionEntries.filter(([action]) => screen.actions.includes(action)).map(([action, label]) => {
                            const inherited = !!edit.personal?.inherited[screen.key]?.includes(action);
                            const checked = inherited || !!form.permissions[screen.key]?.includes(action);
                            const text = screen.actionLabels?.[action] || label;
                            return <label key={action} className={'relative flex min-h-10 max-w-full cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-xs ' + (checked ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-200 text-slate-700')}>
                              <input type="checkbox" className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed" aria-label={screen.name + ': ' + (screen.actionLabels?.[action] || label)}
                                disabled={inherited || !admin && !canUseScreen(screen.key, action)} checked={checked} onChange={event => toggle(screen.key, action, event.target.checked)} />
                              <span aria-hidden="true" className={'relative mt-0.5 h-4 w-7 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-700 peer-focus-visible:ring-offset-2 peer-disabled:opacity-60 ' + (checked ? 'bg-emerald-700' : 'bg-slate-400')}>
                                <span className={'absolute left-0.5 top-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-transform ' + (checked ? 'translate-x-3' : '')} />
                              </span>
                              <span className="min-w-0 break-words">{text}{inherited && ' (từ nhóm)'}</span>
                            </label>;
                          })}
                        </div>}
                      </fieldset>)}
                    </div>
                  </details>;
                })}
              </div>

            </fieldset>
            {modalError && (
              <p role="alert" className="text-red-700">
                {modalError}
              </p>
            )}
          </form>
        </Modal>
      )}
      {assign && (
        <Modal
          isOpen
          title={`Gán nhóm: ${assign.fullName}`}
          onClose={() => {
            if (!busy) setAssign(null);
          }}
        >
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setModalError("");
              try {
                await apiClient.patch(
                  `/permission-groups/accounts/${assign.id}/group`,
                  itAssign ? { groupId, scopeLevel: 'COMPLEX', complexes: assignedComplexes }
                    : repairAssign ? { groupId } : { groupId, enterpriseId: assignedEnterprise, ...(fixedAssignedScope ? { managementUnitIds: assignedUnits } : {}) },
                );
                setAssign(null);
                await load();
              } catch (e) {
                setModalError(message(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <SelectText
              aria-label="Nhóm quyền"
              required
              className={input}
              value={groupId}
              onChange={value => { setGroupId(Number(value)); setAssignedUnits([]); }}
            >
              <option value={0} disabled>
                Chọn nhóm quyền
              </option>
              {groups
                .filter(g => g.isActive && canAssignFleetGroup(assign.role, currentAssignedGroupCode, g.code)
                  && (g.code !== REPAIR_STAFF_GROUP || assign.employeeRecord?.softwareRole === REPAIR_STAFF_GROUP))
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </SelectText>
            {itAssign ? <ComplexScopePicker options={complexes.map(([code, name]) => ({ code, name }))} value={assignedComplexes} onChange={setAssignedComplexes} /> : repairAssign
              ? <p className="text-sm text-slate-600">Khu liên hợp được cấp: {complexes.find(([code]) => code === assign.unit)?.[1] || assign.unit}</p>
              : <>
            <label className="block text-sm">Xí nghiệp của tài khoản (Cơ cấu công ty)<SelectText aria-label="Xí nghiệp tài khoản" className={input} value={assignedEnterprise} onChange={value => { setAssignedEnterprise(value); setAssignedUnits([]); }}><option value="">Không gán xí nghiệp</option>{enterprises.filter(row => row.complexCode === assign.unit || assign.driverManagementScopes.some(scope => scope.complexCode === row.complexCode) || row.id === assign.enterpriseId).map(row => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}</SelectText></label>
            {fixedAssignedScope ? <fieldset className="space-y-2 rounded-xl border p-3">
              <legend className="px-1 text-sm font-semibold">Đơn vị cơ giới / Phạm vi xe *</legend>
              <p className="text-xs text-slate-500">{assignedGroupCode === 'A05' ? 'Chọn một đơn vị cơ giới cho nhân sự kế hoạch.' : 'Chọn đúng đơn vị hoặc khu vực được giao phụ trách.'}</p>
              <ManagementUnitTree ariaLabel="Phạm vi xe tài khoản"
                units={units.filter(unit => assignedComplex
                  ? unit.complexCode === assignedComplex
                  : [assign.unit, ...assign.driverManagementScopes.map(scope => scope.complexCode)].includes(unit.complexCode))}
                selectableIds={assignedGroupCode === 'A05' ? units.filter(unit => !isRegionalManagementUnit(unit)).map(unit => unit.id) : undefined}
                multiple={assignedGroupCode !== 'A05'} value={assignedUnits} onChange={setAssignedUnits} />
            </fieldset> : <p className="text-xs text-slate-500">{assign.role === 'DRIVER' ? 'Tài xế xem công việc và nhật ký của mình.' : 'Giữ nguyên phạm vi KLH/đơn vị của tài khoản khi thay nhóm quyền.'}</p>}
            </>}
            {modalError && (
              <p role="alert" className="text-red-700">
                {modalError}
              </p>
            )}
            <Button type="submit" disabled={busy || !groupId || (itAssign ? !assignedComplexes.length : fixedAssignedScope && !assignedUnits.length)}>
              Lưu phân quyền
            </Button>
          </form>
        </Modal>
      )}
      {accountForm && (
        <Modal
          isOpen
          title="Tạo tài khoản nhân sự nhập liệu"
          size="lg"
          onClose={() => {
            if (!busy) setAccountForm(null);
          }}
        >
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setModalError("");
              try {
                await apiClient.post(
                  "/permission-groups/accounts",
                  itCreate ? { ...accountForm, role: 'FARM_MANAGER', enterpriseId: undefined, managementUnitIds: [] }
                    : repairCreate ? { ...accountForm, role: 'WORKSHOP_MANAGER', enterpriseId: undefined, managementUnitIds: [] }
                    : { ...accountForm, username: accountEmployee?.empCode.trim(), enterpriseId: createEnterpriseId || undefined },
                );
                setAccountForm(null);
                setTab("accounts");
                await load();
              } catch (e) {
                setModalError(message(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="grid gap-3 md:grid-cols-2">
              <AccountEmployeeSelect groupCode={createGroupCode} value={accountForm.employeeRecordId ?? null} onChange={employee => {
                setSelectedAccountEmployee(employee);
                setAccountForm({ ...accountForm, employeeRecordId: employee?.id, username: employee?.empCode || '', fullName: employee?.fullName || '',
                  complexes: employee?.complex ? [employee.complex] : [], managementUnitIds: [], enterpriseId: undefined });
              }} />
              <label className="text-sm">
                Tên đăng nhập
                <input
                  readOnly
                  aria-label="Tên đăng nhập nhập liệu"
                  className={input}
                  value={accountEmployee?.empCode || ''}
                />
              </label>
            </div>
              {!itCreate && !repairCreate && <label className="block text-sm">Nghiệp vụ nhập liệu<SelectText aria-label="Nghiệp vụ nhập liệu" className={input} value={accountForm.role||'FARM_MANAGER'} onChange={value => setAccountForm({...accountForm,role:value as 'FARM_MANAGER'|'WORKSHOP_MANAGER',complexes:[],managementUnitIds:[],enterpriseId:''})}><option value="FARM_MANAGER">Hồ sơ Xe/MMTB & Phân bổ ban đầu</option><option value="WORKSHOP_MANAGER">Nghiệp vụ xưởng, sửa chữa & kiểm định</option></SelectText></label>}
              <label className="block text-sm">
                Mật khẩu khởi tạo
              <input
                type="password"
                required
                minLength={6}
                className={input}
                value={accountForm.password}
                onChange={(e) =>
                  setAccountForm({ ...accountForm, password: e.target.value })
                }
              />
            </label>
            <label className="block text-sm">
              Nhóm quyền
              <SelectText
                aria-label="Nhóm quyền nhập liệu"
                required
                className={input}
                value={accountForm.groupId}
                onChange={value => setAccountForm({
                    ...accountForm,
                    groupId: Number(value),
                    complexes: groups.find(group => group.id === Number(value))?.code === REPAIR_STAFF_GROUP
                      ? (accountEmployee?.complex ? [accountEmployee.complex] : []) : accountForm.complexes,
                    password: groups.find(group => group.id === Number(value))?.code === 'A05' && accountForm.password === 'Thaco@123' ? '' : accountForm.password,
                    managementUnitIds: [],
                  })
                }
              >
                <option value={0} disabled>
                  Chọn nhóm
                </option>
                {groups
                  .filter((g) => g.isActive)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
              </SelectText>
            </label>
            {itCreate ? <ComplexScopePicker options={complexes.map(([code, name]) => ({ code, name }))} value={accountForm.complexes} onChange={values => setAccountForm({ ...accountForm, complexes: values })} /> : <>
            {groups.find(group => group.id === accountForm.groupId)?.code === 'A04' && <label className="block text-sm">Cấp quản lý *<SelectText aria-label="Cấp quản lý tài khoản" className={input} value={scopeLevel} onChange={value => { setScopeLevel(value as 'UNIT' | 'REGION'); setAccountForm({ ...accountForm, enterpriseId: '', managementUnitIds: [] }); }}><option value="UNIT">Đơn vị / Xí nghiệp</option><option value="REGION">Toàn khu vực và các đơn vị trực thuộc</option></SelectText></label>}
            {!regionalCreate && !repairCreate && <label className="block text-sm">Xí nghiệp của tài khoản (nếu có)<SelectText aria-label="Xí nghiệp tạo tài khoản" className={input} disabled={accountForm.role === 'WORKSHOP_MANAGER'} value={createEnterpriseId} onChange={value => setAccountForm({ ...accountForm, enterpriseId: value })}><option value="">Không gán xí nghiệp</option>{enterprises.filter(row => accountForm.complexes.includes(row.complexCode)).map(row => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}</SelectText><span className="text-xs text-slate-500">Kế hoạch mới sử dụng đơn vị cơ giới được cấp.</span></label>}
            <fieldset>
              <legend className="text-sm font-semibold">KLH được cấp</legend>
              <div className="mt-2 flex gap-4">
                {complexes.map(([code, name]) => (
                  <label key={code} className="flex gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={accountForm.complexes.includes(code)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? (repairCreate || accountForm.role === 'WORKSHOP_MANAGER') ? [code]:[...accountForm.complexes, code]
                          : accountForm.complexes.filter((c) => c !== code);
                        setAccountForm({
                          ...accountForm,
                          complexes: next,
                          managementUnitIds:
                            accountForm.managementUnitIds.filter((id) =>
                              units.some(
                                (u) =>
                                  u.id === id && next.includes(u.complexCode),
                              ),
                            ),
                        });
                      }}
                    />
                    {name}
                  </label>
                ))}
              </div>
            </fieldset>
            {!repairCreate && createGroupCode !== 'DRIVER' && <fieldset>
              <legend className="text-sm font-semibold">
                {groups.find(group => group.id === accountForm.groupId)?.code === 'A05' ? 'Đơn vị cơ giới * (bắt buộc)' : createEnterpriseId ? 'Đơn vị cơ giới / Phạm vi xe được cấp' : 'Giới hạn đơn vị (bỏ trống để cấp toàn KLH đã chọn)'}
              </legend>
              <ManagementUnitTree ariaLabel="Phạm vi xe tạo tài khoản" units={units.filter(unit => accountForm.complexes.includes(unit.complexCode))} selectableIds={units.filter(unit => groups.find(group => group.id === accountForm.groupId)?.code === 'A04' ? isRegionalManagementUnit(unit) === (scopeLevel === 'REGION') : groups.find(group => group.id === accountForm.groupId)?.code !== 'A05' || !isRegionalManagementUnit(unit)).map(unit => unit.id)} multiple={groups.find(group => group.id === accountForm.groupId)?.code !== 'A05'} disabled={accountForm.role === 'WORKSHOP_MANAGER'} value={accountForm.managementUnitIds} onChange={ids => setAccountForm({ ...accountForm, managementUnitIds: ids })} />
            </fieldset>}
            </>}
            {modalError && (
              <p role="alert" className="text-red-700">
                {modalError}
              </p>
            )}
            <Button
              type="submit"
              disabled={
                busy || !accountForm.groupId || !accountForm.complexes.length || !accountForm.employeeRecordId || !accountEmployee?.email
              }
            >
              Tạo tài khoản
            </Button>
          </form>
        </Modal>
      )}
    </div>
  );
}
