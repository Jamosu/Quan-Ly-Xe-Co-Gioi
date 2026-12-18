import React from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ArrowRightLeft, Bell, Check, Download, Eye, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Button } from '../common/Button';
import { TableRowActions, TableRowActionsProps, tableRowActionButtons, useTableRowActionAccess } from '../common/TableRowActions';

interface ActionProps {
  children?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
  title?: string;
  'aria-label'?: string;
}

type Control = React.ReactElement<ActionProps>;

function controls(children: React.ReactNode, access: ReturnType<typeof useTableRowActionAccess>): Control[] | null {
  const result: Control[] = [];
  for (const child of React.Children.toArray(children)) {
    if (!React.isValidElement<ActionProps>(child)) return null;
    if (child.type === TableRowActions) {
      result.push(...tableRowActionButtons(child.props as TableRowActionsProps, access) as Control[]);
    } else if (child.type === 'button' || child.type === Button || child.type === 'a' || child.type === Link || child.type === NavLink) {
      result.push(child);
    } else if (child.type === React.Fragment || child.type === 'div' || child.type === 'span') {
      const nested = controls(child.props.children, access);
      if (!nested) return null;
      result.push(...nested);
    } else {
      return null;
    }
  }
  return result;
}

function actionText(children: React.ReactNode): string {
  return React.Children.toArray(children).map(node =>
    React.isValidElement<ActionProps>(node) ? actionText(node.props.children) : String(node),
  ).join(' ').trim();
}

function getActionIcon(label: string) {
  const name = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
  if (/xoa|loai bien/.test(name)) return Trash2;
  if (/tu choi|tra lai|huy/.test(name)) return X;
  if (/sua|chinh|cap nhat/.test(name)) return Pencil;
  if (/tai|xuat|excel/.test(name) && !/tai san|tai xe/.test(name)) return Download;
  if (/them|tao|nhap|lap/.test(name)) return Plus;
  if (/duyet|xac nhan|chap nhan/.test(name)) return Check;
  if (/nhac|don doc/.test(name)) return Bell;
  if (/giao|muon|dieu chuyen|tiep tuc/.test(name)) return ArrowRightLeft;
  return Eye;
}

export function TableActionCell({ children }: { children: React.ReactNode }) {
  const access = useTableRowActionAccess();
  const actions = controls(children, access);
  if (!actions?.length) return <>{children}</>;
  const perLine = actions.length === 4 ? 2 : 3;
  const renderAction = (action: Control, index: number) => {
    const label = action.props['aria-label'] || actionText(action.props.children) || action.props.title || 'Thực hiện tác vụ';
    const Icon = getActionIcon(label);
    const existingIcon = action.props.icon || React.Children.toArray(action.props.children).find(node =>
      React.isValidElement(node) && (node.type === 'svg' || typeof node.type !== 'string'),
    );
    return React.cloneElement(action, {
      key: index,
      ...(action.type === Button ? { icon: undefined } : {}),
      title: action.props.title || label,
      'aria-label': label,
      className: `${action.props.className || ''} table-action-icon`,
    }, <span aria-hidden="true" className="inline-flex shrink-0">{existingIcon || <Icon size={16} />}</span>,
    <span className="sr-only">{label}</span>);
  };
  return <div className="table-row-actions table-action-cell" onClick={event => event.stopPropagation()}>
    {Array.from({ length: Math.ceil(actions.length / perLine) }, (_, index) => (
      <div className="table-action-line" key={index}>
        {actions.slice(index * perLine, (index + 1) * perLine).map(renderAction)}
      </div>
    ))}
  </div>;
}
