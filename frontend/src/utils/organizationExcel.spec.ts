import { describe, expect, it } from 'vitest';
import { organizationParent, organizationPath, parseOrganizationSheet, organizationIdMatches } from './organizationExcel';
describe('Organization Excel', () => {
  it('parses region headers and keeps regions and enterprises as KLH children', () => {
    const [region] = parseOrganizationSheet([['Mã khu vực', 'Tên khu vực', 'Mã khu liên hợp', 'Mã khu vực trên xe'], ['KM_AD', 'AD', 'KM', 'AD']], 'REGION', 'source');
    expect(region).toMatchObject({ code: 'KM_AD', name: 'AD', parentCode: 'KM', vehicleRegionCode: 'AD' });
    const root = { id: 'km', type: 'COMPLEX', code: 'KM', name: 'Koun Mom' };
    const child = { id: 'ad', ...region };
    expect(organizationPath(child, [root, child])).toBe('Koun Mom → AD');
    const enterprise = { id: 'xn', type: 'ENTERPRISE', code: 'XN', name: 'XN', parentCode: 'KM' };
    expect(organizationParent(enterprise, [root, child, enterprise])?.id).toBe('km');
  });
  it('keeps old parent IDs usable after merging an enterprise', () => {
    const parent = { id: 'BE01', type: 'ENTERPRISE', code: 'XN_CHUOI_DP1', name: 'XN', metadataJson: { organizationMergedIds: ['OLD'] } };
    const child = { id: 'nt', type: 'FARM', code: 'NT', name: 'NT', parentCode: 'XN_CHUOI_DP1', metadataJson: { organizationParentId: 'OLD' } };
    expect(organizationParent(child, [parent, child])?.id).toBe('BE01');
    expect(organizationIdMatches(parent, 'OLD')).toBe(true);
  });
  it('parses source headers at row eight and preserves source row, both areas and numeric zero', () => {
    const result = parseOrganizationSheet([['DỮ LIỆU NỀN'], [], [], [], [], [], [], ['STT', 'Mã nông trường', 'Tên nông trường', 'Thuộc xí nghiệp', 'Thuộc loại', 'Diện tích trồng chuối (ha đông đặc)', 'Diện tích quy hoạch(ha)'], [1, 'BE01.00.01', 'NT 1', 'BE01 - Xí nghiệp 1', 'Nông trường', 0, 4.16]], 'FARM', 'source');
    expect(result[0]).toMatchObject({ sourceRow: 9, code: 'BE01.00.01', parentCode: 'BE01', cultivatedAreaHa: 0, plannedAreaHa: 4.16 });
  });
  it('keeps plot ancestry and cultivation status separate from catalog status', () => {
    const result = parseOrganizationSheet([['Mã thửa', 'Tên thửa', 'Mã Xí nghiệp', 'Mã Nông trường', 'Mã Lô', 'Trạng thái thửa'], ['0001', 'Thửa 1', 'XN', 'NT', 'L', 'Đầu tư']], 'LAND_PARCEL', 'source');
    expect(result[0]).toMatchObject({ code: '0001', parentCode: 'L', enterpriseCode: 'XN', farmCode: 'NT', plotStatus: 'Đầu tư' });
    expect(result[0].status).toBeUndefined();
  });
  it('rejects wrong headers, negative and ambiguous numeric strings', () => {
    expect(() => parseOrganizationSheet([['Other']], 'FARM', 'source')).toThrow('tiêu đề');
    for (const value of [-1, '1,234.5', 'unknown']) {
      const row = parseOrganizationSheet([['Mã', 'Tên', 'DT quy hoạch (ha)'], ['A', 'Name', value]], 'FARM', 'source')[0];
      expect(row.fieldErrors?.plannedAreaHa[0]).toContain('diện tích');
      expect(row.originalValues?.plannedAreaHa).toBe(value);
    }
  });
  it('reads exported record and parent IDs for a safe roundtrip', () => {
    expect(parseOrganizationSheet([['Mã', 'Tên', 'Mã cấp trên', 'ID hồ sơ', 'ID cấp trên'], ['A', 'Name', 'P', 'id-a', 'id-p']], 'FARM', 'export')[0]).toMatchObject({ targetId: 'id-a', parentId: 'id-p' });
  });
  it('refuses ambiguous legacy parents and follows explicit IDs in the hierarchy path', () => {
    const nodes = [{ id: '1', type: 'ENTERPRISE', code: 'XN', name: 'XN 1' }, { id: '2', type: 'ENTERPRISE', code: 'XN', name: 'XN 2' }, { id: '3', type: 'FARM', code: 'NT', name: 'NT 1', parentCode: 'XN' }];
    expect(organizationParent(nodes[2], nodes)).toBeUndefined();
    const child = { ...nodes[2], metadataJson: { organizationParentId: '2' } };
    expect(organizationPath(child, nodes)).toBe('XN 2 → NT 1');
    expect(organizationParent({ ...nodes[2], parentCode: 'BE01' }, nodes.map(node => node.id === '2' ? { ...node, metadataJson: { organizationSourceCodes: ['BE01'] } } : node))?.id).toBe('2');
  });
});
