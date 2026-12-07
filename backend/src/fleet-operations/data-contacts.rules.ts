export interface EffectiveContact { id: number; sourceCode?: string; contactRole: string; delegatesContactId?: number | null; effectiveFrom: Date; effectiveTo: Date | null; revokedAt: Date | null }
export function effectiveContacts<T extends EffectiveContact>(contacts: T[], at: Date, source = 'XN'): T[] {
  const active = contacts.filter(row => (row.sourceCode || 'XN') === source && row.effectiveFrom <= at && (!row.effectiveTo || row.effectiveTo > at) && (!row.revokedAt || row.revokedAt > at));
  const substituted = new Set(active.filter(row => row.contactRole === 'DELEGATE').map(row => row.delegatesContactId));
  return active.filter(row => !substituted.has(row.id) && (row.contactRole !== 'DELEGATE' || active.some(parent => parent.id === row.delegatesContactId)));
}
export function responsibleContacts<T extends EffectiveContact>(contacts: T[], start: Date, end: Date, source = 'XN'): T[] {
  const instants = new Set([+start, ...contacts.flatMap(row => [row.effectiveFrom, row.effectiveTo, row.revokedAt].filter((date): date is Date => !!date && date > start && date < end).map(Number))]);
  return [...new Map([...instants].flatMap(at => effectiveContacts(contacts, new Date(at), source)).map(row => [row.id, row])).values()];
}
