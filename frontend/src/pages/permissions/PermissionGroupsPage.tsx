import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { AccountEmployeeSelect } from '../../components/permissions/AccountEmployeeSelect';
import { SelectText } from '../../components/common/SelectText';
import { ManagementUnitTree } from '../../components/permissions/ManagementUnitTree';
import { ComplexScopePicker } from '../../components/permissions/ComplexScopePicker';
import { canAssignFleetGroup, IT_GROUP, usesFixedUnitScope } from '../../../../backend/src/permissions/permission-catalog';
import { useEffect, useState } from "react";
import { Plus, Power, UserPlus } from "lucide-react";
import { apiClient } from "../../api/client";
import { useAppStore } from "../../store/useAppStore";
import { usePermissions } from "../../store/usePermissions";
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
  const phone = usePhoneLayout();
  const admin = isCatalogAdmin(useAppStore((s) => s.currentUser));
  const complexes = (useScopeCatalog('COMPLEX', admin) || []).map(row => [row.code, row.name] as const);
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
  const [edit, setEdit] = useState<{ id?: number; readOnly?: boolean } | null>(
      null,
    ),
    [form, setForm] = useState(blank);
  const [module, setModule] = useState("ALL");
  const [accountEmail, setAccountEmail] = useState('');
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
    if (admin) void load();
  }, [admin]);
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
            permissions: structuredClone(group.permissions),
          }
        : blank,
    );
    setModule("ALL");
    setModalError("");
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!edit || edit.readOnly) return;
    setBusy(true);
    setModalError("");
    try {
      if (edit.id) await apiClient.patch(`/permission-groups/${edit.id}`, form);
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
      const parent = access?.screens.find(screen => screen.key === key)?.parent;
      if (checked && parent) permissions[parent] = [...new Set([...(permissions[parent] || []), 'view'])];
      if (!checked && action === 'view') for (const screen of access?.screens || []) {
        if (screen.parent === key) permissions[screen.key] = [];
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
              onEdit={() => open(r)}
              disabledEdit={busy}
              onDelete={() => void remove(r)}
              disabledDelete={!!r._count.users || busy}
            />
            <button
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
            </button>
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
        <Button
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
        </Button>
      ),
    },
  ];
  if (!admin) return <p role="alert">Chỉ Admin được quản trị nhóm quyền.</p>;
  const scopedActions = access?.scopedGroupActions?.[form.code];
  const assignedGroupCode = groups.find(group => group.id === groupId)?.code;
  const itAssign = assignedGroupCode === IT_GROUP;
  const itCreate = groups.find(group => group.id === accountForm?.groupId)?.code === IT_GROUP;
  const fixedAssignedScope = usesFixedUnitScope(assignedGroupCode);
  const assignedComplex = enterprises.find(row => row.id === assignedEnterprise)?.complexCode;
  const currentAssignedGroupCode = groups.find(group => group.id === assign?.permissionGroupId)?.code;
  const screens = (access?.screens || []).flatMap(screen => {
    if (!scopedActions) return [screen];
    const allowed = scopedActions[screen.key];
    return allowed ? [{ ...screen, actions: screen.actions.filter(action => allowed.includes(action)) }] : [];
  });
  const actionEntries = Object.entries(access?.actions || {}).filter(([action]) => !scopedActions || screens.some(screen => screen.actions.includes(action)));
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
          <Button
            variant="outline"
            icon={<UserPlus size={16} />}
            onClick={() => {
              setScopeLevel('UNIT');
              setAccountForm({
                username: "",
                fullName: "",
                password: "",
                groupId: 0,
                complexes: [],
                managementUnitIds: [],
              });
              setModalError("");
            }}
          >
            Tạo tài khoản nhập liệu
          </Button>
          <Button icon={<Plus size={16} />} onClick={() => open()}>
            Tạo nhóm quyền
          </Button>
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
          <Button
            variant="outline"
            icon={<UserPlus size={16} />}
            onClick={() => {
              setScopeLevel('UNIT');
              setAccountForm({
                username: "",
                fullName: "",
                password: "",
                groupId: 0,
                complexes: [],
                managementUnitIds: [],
              });
              setModalError("");
            }}
          >
            Tạo tài khoản nhập liệu
          </Button>
          <Button icon={<Plus size={16} />} onClick={() => open()}>
            Tạo nhóm quyền
          </Button>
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
            edit.readOnly
              ? "Chi tiết nhóm quyền"
              : edit.id
                ? "Sửa nhóm quyền"
                : "Tạo nhóm quyền"
          }
          onClose={() => {
            if (!busy) setEdit(null);
          }}
          footer={phone && !edit.readOnly ? <>
            <Button type="button" variant="outline" onClick={() => setEdit(null)} disabled={busy}>Đóng</Button>
            <Button type="submit" form="permission-group-form" disabled={busy}>Lưu nhóm quyền</Button>
          </> : undefined}
        >
          <form id="permission-group-form" onSubmit={save} className="space-y-4">
            <fieldset disabled={busy || edit.readOnly} className="space-y-4">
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
              <label className="block max-w-sm text-sm">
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
              {phone ? <div>
                {[...new Set(screens.filter(screen => module === 'ALL' || screen.group === module).map(screen => screen.group))].map(group => {
                  const groupScreens = screens.filter(screen => screen.group === group);
                  return <details key={group} open={module === group} className="mb-2 rounded-xl border p-2">
                    <summary className="min-h-11 cursor-pointer py-2 font-semibold">{group}</summary>
                    <details className="rounded-lg bg-slate-50 p-2">
                      <summary className="cursor-pointer py-2 font-medium">Áp dụng cho cả phân hệ</summary>
                      <div className="mobile-rights-checks">
                        {actionEntries.map(([action, label]) => {
                          const eligible = groupScreens.filter(screen => screen.actions.includes(action));
                          return eligible.length > 0 && <label key={action}>
                            <input type="checkbox" aria-label={`${group}: Chọn tất cả ${label}`}
                              checked={eligible.every(screen => form.permissions[screen.key]?.includes(action))}
                              onChange={event => eligible.forEach(screen => toggle(screen.key, action, event.target.checked))} />
                            <span>{label}</span>
                          </label>;
                        })}
                      </div>
                    </details>
                    {groupScreens.map(screen => (
                      <fieldset key={screen.key} className="mobile-rights-fieldset">
                        <legend className="px-1 font-semibold">{screen.name}</legend>
                        {screen.parent && <p className="text-xs text-emerald-700">Menu con · cần quyền thao tác của phân hệ</p>}
                        {screen.adminOnly && <p className="text-xs text-amber-700">Chỉ Admin hệ thống</p>}
                        <div className="mobile-rights-checks">
                          {actionEntries.filter(([action]) => screen.actions.includes(action)).map(([action, label]) => (
                            <label key={action}>
                              <input type="checkbox" aria-label={`${screen.name}: ${screen.actionLabels?.[action] || label}`}
                                checked={!!form.permissions[screen.key]?.includes(action)}
                                onChange={event => toggle(screen.key, action, event.target.checked)} />
                              <span>{screen.actionLabels?.[action] || (action === 'delete' ? 'Xóa / Loại biên' : label)}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    ))}
                  </details>;
                })}
              </div> : <div className="overflow-x-auto rounded-xl border">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="p-2 text-left">Nhóm menu / Màn hình</th>
                      {actionEntries.map(([a, label]) => (
                        <th key={a} className="p-2 text-center">
                          <div>{a === 'delete' ? 'Xóa / Loại biên' : label}</div>
                          <input
                            type="checkbox"
                            aria-label={`Chọn tất cả ${label}`}
                            disabled={!screens.some(s=>(module==='ALL'||s.group===module)&&s.actions.includes(a))}
                            checked={screens
                              .filter(
                                (s) =>
                                  (module === "ALL" || s.group === module) &&
                                  s.actions.includes(a),
                              )
                              .every((s) =>
                                form.permissions[s.key]?.includes(a),
                              )}
                            onChange={(e) =>
                              screens
                                .filter(
                                  (s) =>
                                    (module === "ALL" || s.group === module) &&
                                    s.actions.includes(a),
                                )
                                .forEach((s) =>
                                  toggle(s.key, a, e.target.checked),
                                )
                            }
                          />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {screens
                      .filter((s) => module === "ALL" || s.group === module)
                      .map((s) => (
                        <tr key={s.key} className="border-t">
                          <td className="p-3">
                            <div className="text-slate-500">{s.group}</div>
                            <b>{s.name}</b>
                            {s.parent && <small className="block text-emerald-700">Menu con · cần quyền thao tác của phân hệ</small>}
                            {s.adminOnly && <small className="block text-amber-700">Chỉ Admin hệ thống</small>}
                          </td>
                          {actionEntries.map(([a, label]) => (
                            <td key={a} className="p-2 text-center">
                              {s.actions.includes(a) ? (
                                <input
                                  type="checkbox"
                                  aria-label={`${s.name}: ${s.actionLabels?.[a] || label}`}
                                  title={s.actionLabels?.[a] || label}
                                  checked={
                                    !!form.permissions[s.key]?.includes(a)
                                  }
                                  onChange={(e) =>
                                    toggle(s.key, a, e.target.checked)
                                  }
                                />
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                              {s.actions.includes(a) && s.actionLabels?.[a] && <span className="block text-slate-600">{s.actionLabels[a]}</span>}
                            </td>
                          ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>}
              <p className="text-xs text-slate-500">
                {form.code === 'DRIVER' ? <>Tài xế chỉ xem công việc, nhật ký và thông báo của mình.</> : <>{scopedActions && <span className="mb-1 block">{form.code === IT_GROUP ? 'CNTT sử dụng các quyền hiển thị trong những KLH Super Admin đã cấp.' : 'Nhóm này chỉ hiện các quyền đã hỗ trợ giới hạn dữ liệu theo XN.'}</span>}
                Bỏ Hiển thị sẽ bỏ toàn bộ quyền của màn hình. Nhập Excel cần
                quyền Tạo mới; có đơn vị trong file cần thêm quyền Tạo mới ở
                Phân bổ. Tài khoản giới hạn từng đơn vị chỉ sửa hồ sơ đã phân
                bổ; tạo hồ sơ chưa phân bổ cần phạm vi toàn KLH.</>}
              </p>
            </fieldset>
            {modalError && (
              <p role="alert" className="text-red-700">
                {modalError}
              </p>
            )}
            {!edit.readOnly && !phone && (
              <Button type="submit" disabled={busy}>
                Lưu nhóm quyền
              </Button>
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
                    : { groupId, enterpriseId: assignedEnterprise, ...(fixedAssignedScope ? { managementUnitIds: assignedUnits } : {}) },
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
                .filter(g => g.isActive && canAssignFleetGroup(assign.role, currentAssignedGroupCode, g.code))
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </SelectText>
            {itAssign ? <ComplexScopePicker options={complexes.map(([code, name]) => ({ code, name }))} value={assignedComplexes} onChange={setAssignedComplexes} /> : <>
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
                  itCreate ? { ...accountForm, role: 'FARM_MANAGER', enterpriseId: undefined, managementUnitIds: [] } : accountForm,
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
              <AccountEmployeeSelect value={accountForm.employeeRecordId ?? null} onChange={employee => {
                setAccountEmail(employee?.email || '');
                setAccountForm({ ...accountForm, employeeRecordId: employee?.id, fullName: employee?.fullName || '',
                  complexes: employee?.complex ? [employee.complex] : [], managementUnitIds: [], enterpriseId: '' });
              }} />
              <label className="text-sm">
                Tên đăng nhập
                <input
                  required
                  pattern="[a-zA-Z0-9._-]{3,100}"
                  aria-label="Tên đăng nhập nhập liệu"
                  className={input}
                  value={accountForm.username}
                  onChange={(e) =>
                    setAccountForm({ ...accountForm, username: e.target.value })
                  }
                />
              </label>
            </div>
              {!itCreate && <label className="block text-sm">Nghiệp vụ nhập liệu<SelectText aria-label="Nghiệp vụ nhập liệu" className={input} value={accountForm.role||'FARM_MANAGER'} onChange={value => setAccountForm({...accountForm,role:value as 'FARM_MANAGER'|'WORKSHOP_MANAGER',complexes:[],managementUnitIds:[],enterpriseId:''})}><option value="FARM_MANAGER">Hồ sơ Xe/MMTB & Phân bổ ban đầu</option><option value="WORKSHOP_MANAGER">Nghiệp vụ xưởng, sửa chữa & kiểm định</option></SelectText></label>}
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
                    managementUnitIds: [],
                    enterpriseId: undefined,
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
            {!(groups.find(group => group.id === accountForm.groupId)?.code === 'A04' && scopeLevel === 'REGION') && <label className="block text-sm">Xí nghiệp của tài khoản (nếu có)<SelectText aria-label="Xí nghiệp tạo tài khoản" className={input} disabled={accountForm.role === 'WORKSHOP_MANAGER'} value={accountForm.enterpriseId || ''} onChange={value => setAccountForm({ ...accountForm, enterpriseId: value })}><option value="">Không gán xí nghiệp</option>{enterprises.filter(row => accountForm.complexes.includes(row.complexCode)).map(row => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}</SelectText><span className="text-xs text-slate-500">Kế hoạch mới sử dụng đơn vị cơ giới được cấp.</span></label>}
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
                          ? accountForm.role==='WORKSHOP_MANAGER'?[code]:[...accountForm.complexes, code]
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
            {groups.find(group => group.id === accountForm.groupId)?.code !== 'DRIVER' && <fieldset>
              <legend className="text-sm font-semibold">
                {groups.find(group => group.id === accountForm.groupId)?.code === 'A05' ? 'Đơn vị cơ giới * (bắt buộc)' : accountForm.enterpriseId ? 'Đơn vị cơ giới / Phạm vi xe được cấp' : 'Giới hạn đơn vị (bỏ trống để cấp toàn KLH đã chọn)'}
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
                busy || !accountForm.groupId || !accountForm.complexes.length || !accountForm.employeeRecordId || !accountEmail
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
