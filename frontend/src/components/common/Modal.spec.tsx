import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Modal } from './Modal';

afterEach(() => { cleanup(); vi.restoreAllMocks(); document.body.style.overflow = ''; });
it('keeps focus inside the dialog and restores focus and scrolling on close', () => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  const trigger = document.createElement('button'); document.body.append(trigger); trigger.focus();
  document.body.style.overflow = 'auto';
  const close = vi.fn();
  const { rerender } = render(<Modal isOpen onClose={close} title="Biểu mẫu"><input aria-label="Tên" /></Modal>);
  const first = screen.getByTitle('Đóng biểu mẫu'), last = screen.getByRole('button', { name: 'Đóng' });
  expect(first).toHaveFocus(); expect(document.body.style.overflow).toBe('hidden');
  fireEvent.keyDown(first, { key: 'Tab', shiftKey: true }); expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: 'Tab' }); expect(first).toHaveFocus();
  screen.getByLabelText('Tên').focus();
  rerender(<Modal isOpen onClose={close} title="Biểu mẫu"><input aria-label="Tên" /></Modal>);
  expect(screen.getByLabelText('Tên')).toHaveFocus();
  fireEvent.keyDown(window, { key: 'Escape' }); expect(close).toHaveBeenCalledTimes(1);
  rerender(<Modal isOpen={false} onClose={close} title="Biểu mẫu">{null}</Modal>);
  expect(trigger).toHaveFocus(); expect(document.body.style.overflow).toBe('auto'); trigger.remove();
});
