import { downloadDriveFile, driveDownloadTarget } from './drive-file';

afterEach(() => jest.restoreAllMocks());

it('uses the Drive file ID or exports a Google Sheet as an Excel workbook', () => {
  expect(driveDownloadTarget('https://drive.google.com/file/d/doc-1/view?resourcekey=abc', 'excel').href)
    .toBe('https://drive.usercontent.google.com/download?export=download&id=doc-1&resourcekey=abc');
  expect(driveDownloadTarget('https://docs.google.com/spreadsheets/d/sheet_1/edit?gid=2#gid=2', 'excel').href)
    .toBe('https://docs.google.com/spreadsheets/d/sheet_1/export?format=xlsx');
  expect(() => driveDownloadTarget('https://drive.google.com/drive/folders/example', 'excel')).toThrow();
  expect(() => driveDownloadTarget('https://files.company.test/share/report.xlsx', 'excel')).toThrow('Google Drive');
});

it('does not follow redirects outside the allowed Google download hosts', async () => {
  const fetcher = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(null, {
    status: 302, headers: { location: 'https://example.test/download' },
  }));
  await expect(downloadDriveFile('https://drive.google.com/file/d/workbook/view', 'excel')).rejects.toThrow('quyền tải xuống');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('limits bytes and returns valid workbook data with the source filename', async () => {
  const bytes = Buffer.from('504b03040000', 'hex');
  const mockResponse = () => new Response(bytes, {
    headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': "attachment; filename*=UTF-8''Nhat%20ky.xlsx" },
  });
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(mockResponse()).mockResolvedValueOnce(mockResponse());
  const link = 'https://drive.google.com/file/d/workbook/view';
  await expect(downloadDriveFile(link, 'excel', 4)).rejects.toThrow('dung lượng');
  await expect(downloadDriveFile(link, 'excel')).resolves.toMatchObject({ buffer: bytes, originalname: 'Nhat ky.xlsx' });
});

it('enforces 10 MB for both advertised length and streamed bytes from Drive', async () => {
  const limit = 10 * 1024 * 1024;
  const link = 'https://drive.google.com/file/d/workbook/view';
  jest.spyOn(global, 'fetch')
    .mockResolvedValueOnce(new Response('x', { headers: { 'content-length': String(limit + 1) } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(limit + 1)));
  await expect(downloadDriveFile(link, 'excel')).rejects.toThrow('tối đa 10 MB');
  await expect(downloadDriveFile(link, 'excel')).rejects.toThrow('tối đa 10 MB');
});
