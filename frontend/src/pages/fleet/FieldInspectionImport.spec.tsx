import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { apiClient } from '../../api/client';
import { FieldInspectionImport } from './FieldInspectionImport';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('previews and imports the same local workbook with the selected complex', async () => {
  const post = vi.spyOn(apiClient, 'postForm')
    .mockResolvedValueOnce({ data: { data: { rows: [{ errors: [] }] } } })
    .mockResolvedValueOnce({ data: { data: { created: 1, skipped: 0 } } });
  const saved = vi.fn();
  render(<FieldInspectionImport complexCode="KOUN_MOM" onSaved={saved} />);
  const file = new File(['data'], 'kiem-tra.xlsx');
  fireEvent.change(screen.getByLabelText('Tệp Excel kiểm tra hiện trường'), { target: { files: [file] } });
  fireEvent.click(screen.getByRole('button', { name: 'Nhập Excel' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith('Đã nhập 1 biên bản.'));
  expect(post.mock.calls.map(call => call[0])).toEqual(['/field-inspections/import/preview', '/field-inspections/import']);
  for (const [, body] of post.mock.calls) {
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get('file')).toBe(file);
    expect((body as FormData).get('payload')).toBe(JSON.stringify({ complexCode: 'KOUN_MOM' }));
  }
});

it('clears the previous selection on a wrong file type and blocks submission', () => {
  render(<FieldInspectionImport onSaved={vi.fn()} />);
  const input = screen.getByLabelText('Tệp Excel kiểm tra hiện trường');
  const submit = screen.getByRole('button', { name: 'Nhập Excel' });
  fireEvent.change(input, { target: { files: [new File(['data'], 'a.xls')] } });
  expect(submit).toBeEnabled();
  fireEvent.change(input, { target: { files: [new File(['data'], 'b.pdf')] } });
  expect(screen.getByRole('alert')).toHaveTextContent(/b.pdf.*sai định dạng/);
  expect(submit).toBeDisabled();
});
