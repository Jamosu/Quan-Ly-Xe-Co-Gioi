import { expect, it } from 'vitest';
import { fleetCodeSuggestion } from './fleetCodeSuggestion';
it('uses the smallest free number across different names and preserves padding', () => {
 const all = [1,2,3,4,6].map((n,i) => ({ name: i === 0 ? 'Máy đào' : 'Tên khác', code: `CHT-MĐA-${String(n).padStart(3,'0')}` }));
 expect(fleetCodeSuggestion('máy đào', all, all)).toMatchObject({ code: 'CHT-MĐA-005', reason: expect.stringContaining('Tên khác') });
 all.push({ name: 'Khác nữa', code: 'CHT-MĐA-5' });
 expect(fleetCodeSuggestion('Máy đào', all, all).code).toBe('CHT-MĐA-007');
});
it('does not invent a prefix for empty, unknown or ambiguous names', () => {
 const all = [{ name: 'Xe', code: 'CHT-001' }, { name: 'Xe', code: 'TNL-001' }];
 for (const name of ['', 'Tên mới', 'Xe']) expect(fleetCodeSuggestion(name, all, all).code).toBe('');
});
