import { effectiveContacts, responsibleContacts } from './data-contacts.rules';
describe('UC32 — hiệu lực theo nguồn và ủy quyền', () => {
  const at = (date: string) => new Date(`2026-11-${date}T00:00:00+07:00`);
  const primary = { id: 1, sourceCode: 'XN', contactRole: 'PRIMARY', effectiveFrom: at('01'), effectiveTo: null, revokedAt: null };
  const backup = { ...primary, id: 2, contactRole: 'BACKUP' };
  const delegate = { ...primary, id: 3, contactRole: 'DELEGATE', delegatesContactId: 1, effectiveFrom: at('10'), effectiveTo: at('12') };
  it('replaces responsibility only inside the delegation window and restores the original automatically', () => {
    expect(effectiveContacts([primary, backup, delegate], at('09')).map(row => row.id)).toEqual([1, 2]);
    expect(effectiveContacts([primary, backup, delegate], at('10')).map(row => row.id)).toEqual([2, 3]);
    expect(effectiveContacts([primary, backup, delegate], at('12')).map(row => row.id)).toEqual([1, 2]);
  });
  it('keeps source responsibilities separate without assigning GNVC days to XN contacts', () => {
    const gnvc = { ...primary, id: 4, sourceCode: 'GNVC' };
    expect(effectiveContacts([primary, gnvc], at('10'), 'GNVC').map(row => row.id)).toEqual([4]);
    expect(effectiveContacts([primary, gnvc], at('10')).map(row => row.id)).toEqual([1]);
  });
  it('preserves historic responsibility after early revocation and ignores orphan delegation', () => {
    const revoked = { ...delegate, revokedAt: at('11') };
    expect(effectiveContacts([primary, revoked], at('10')).map(row => row.id)).toEqual([3]);
    expect(effectiveContacts([primary, revoked], at('11')).map(row => row.id)).toEqual([1]);
    expect(effectiveContacts([delegate], at('10'))).toEqual([]);
  });
  it('attributes a day to both people when delegation ends within the day, once per person', () => {
    const revoked = { ...delegate, revokedAt: new Date(+at('11') + 12 * 3600000) };
    expect(responsibleContacts([primary, revoked], at('11'), at('12')).map(row => row.id).sort()).toEqual([1, 3]);
    expect(responsibleContacts([primary, delegate], at('10'), at('11')).map(row => row.id)).toEqual([3]);
  });
  it('hands over at exactly one instant and preserves each historical responsibility', () => {
    const end = at('12');
    const old = { ...primary, effectiveTo: end };
    const next = { ...primary, id: 4, effectiveFrom: end };
    expect(effectiveContacts([old, next], new Date(+end - 1)).map(row => row.id)).toEqual([1]);
    expect(effectiveContacts([old, next], end).map(row => row.id)).toEqual([4]);
    expect(responsibleContacts([old, next], at('11'), at('12')).map(row => row.id)).toEqual([1]);
    expect(responsibleContacts([old, next], at('12'), at('13')).map(row => row.id)).toEqual([4]);
  });
});
