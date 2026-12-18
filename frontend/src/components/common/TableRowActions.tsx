import React from 'react';
import { Archive, Eye, PenSquare, Trash2 } from 'lucide-react';
import { isCatalogAdmin } from '../../config/fleetCatalogs';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, usePermissions } from '../../store/usePermissions';

export interface TableRowActionsProps {
  onView?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  viewTitle?: string;
  editTitle?: string;
  deleteTitle?: string;
  disabledView?: boolean;
  disabledEdit?: boolean;
  disabledDelete?: boolean;
  archive?: boolean;
  className?: string;
  /** Mặc định true: Chỉ tài khoản Admin mới thấy và thực thi nút Xóa */
  requireAdminToDelete?: boolean;
}

export function useTableRowActionAccess() {
  const currentUser = useAppStore(state => state.currentUser);
  const access = usePermissions(state => state.access);
  return {
    isAdmin: isCatalogAdmin(currentUser),
    canEdit: !access?.groupId || canUsePath(window.location.pathname, 'edit'),
    canDelete: !access?.groupId || canUsePath(window.location.pathname, 'delete'),
  };
}

export function tableRowActionButtons({
  onView,
  onEdit,
  onDelete,
  viewTitle = 'Xem chi tiết',
  editTitle = 'Chỉnh sửa',
  deleteTitle = 'Xóa',
  disabledView = false,
  disabledEdit = false,
  disabledDelete = false,
  archive = false,
  requireAdminToDelete = true,
}: TableRowActionsProps, access: ReturnType<typeof useTableRowActionAccess>) {
  return React.Children.toArray([
      onView && (
        <button
          key="view"
          type="button"
          onClick={onView}
          disabled={disabledView}
          title={viewTitle}
          aria-label={viewTitle}
          className="p-1 hover:bg-slate-100 text-slate-700 rounded transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <Eye className="w-3.5 h-3.5" />
        </button>
      ),
      onEdit && access.canEdit && (
        <button
          key="edit"
          type="button"
          onClick={onEdit}
          disabled={disabledEdit}
          title={editTitle}
          aria-label={editTitle}
          className="p-1 hover:bg-slate-100 text-slate-700 rounded transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <PenSquare className="w-3.5 h-3.5" />
        </button>
      ),
      onDelete && (!requireAdminToDelete || access.isAdmin) && access.canDelete && (
        <button
          key="delete"
          type="button"
          onClick={onDelete}
          disabled={disabledDelete}
          title={deleteTitle}
          aria-label={deleteTitle}
          className="p-1 hover:bg-red-50 text-red-600 rounded transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
        >
          {archive ? <Archive className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
        </button>
      ),
  ]);
}

export const TableRowActions: React.FC<TableRowActionsProps> = props => {
  const access = useTableRowActionAccess();
  return (
    <div
      className={`table-row-actions flex flex-nowrap items-center justify-center gap-2 ${props.className || ''}`}
      onClick={event => event.stopPropagation()}
    >
      {tableRowActionButtons(props, access)}
    </div>
  );
};

export default TableRowActions;
