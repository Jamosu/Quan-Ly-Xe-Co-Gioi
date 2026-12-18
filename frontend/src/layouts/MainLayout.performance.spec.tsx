import React, { lazy, Suspense, useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { MainLayout } from './MainLayout';
import { useAppStore } from '../store/useAppStore';

const counts = vi.hoisted(() => ({ renders: 0, mounts: 0 }));
vi.mock('../components/auth/PermissionBoundary', () => ({PermissionBoundary:({children}: {children:React.ReactNode})=>children}));
vi.mock('./Sidebar', () => ({ Sidebar: () => { counts.renders++; useEffect(() => { counts.mounts++; }, []); return <nav>Menu chính</nav>; } }));
vi.mock('./Topbar', () => ({ Topbar: () => <header>Bộ lọc chung</header> }));
afterEach(() => { cleanup(); useAppStore.setState({ headerAlert: null }); vi.unstubAllGlobals(); });

it('keeps the shell mounted while loading a new route and ignores unrelated store updates', async () => {
  counts.renders = 0; counts.mounts = 0;
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let resolvePage: (module: { default: React.ComponentType }) => void;
  const Page = lazy(() => new Promise<{ default: React.ComponentType }>(resolve => { resolvePage = resolve; }));
  render(<MemoryRouter><Suspense fallback={<p>Đợi cả ứng dụng</p>}><Routes><Route element={<MainLayout />}><Route index element={<Link to="/next">Trang khác</Link>} /><Route path="next" element={<Page />} /></Route></Routes></Suspense></MemoryRouter>);
  const initialRenders = counts.renders;
  act(() => useAppStore.getState().setHeaderAlert({ type: 'info', message: 'Cập nhật nền' }));
  expect(counts.renders).toBe(initialRenders);
  fireEvent.click(screen.getByRole('link', { name: 'Trang khác' }));
  expect(screen.getByRole('navigation')).toBeVisible(); expect(screen.getByText('Bộ lọc chung')).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('Đang tải màn hình');
  expect(screen.queryByText('Đợi cả ứng dụng')).not.toBeInTheDocument();
  await act(async () => resolvePage!({ default: () => <h1>Trang đã tải</h1> }));
  const content = within(screen.getByRole('main'));
  expect(content.getByRole('heading', { name: 'Trang đã tải' })).toBeVisible();
  expect(content.queryByRole('navigation')).not.toBeInTheDocument();
  expect(counts.mounts).toBe(1);
});

it('refreshes the current page when the main scope changes without remounting an open form', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  useAppStore.setState({ selectedKLH: 'ALL', selectedRegion: 'ALL' });
  const refresh = vi.fn(); window.addEventListener('thaco_refresh_current_page', refresh);
  try {
    render(<MemoryRouter><Routes><Route element={<MainLayout />}><Route index element={<input aria-label="Bản nháp" defaultValue="Giữ nội dung" />} /></Route></Routes></MemoryRouter>);
    act(() => useAppStore.getState().setSelectedKLH('SNOUL'));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh.mock.calls[0][0].detail.scopeChanged).toBe(true);
    expect(screen.getByLabelText('Bản nháp')).toHaveValue('Giữ nội dung');
  } finally { window.removeEventListener('thaco_refresh_current_page', refresh); useAppStore.setState({ selectedKLH: 'ALL', selectedRegion: 'ALL' }); }
});
