import { SelectText } from '../common/SelectText';
export interface WorkFenceChoice { id: string; name: string; vehicleIds: number[] }
export function WorkFenceSelect({ choices = [], assetKey, value, onChange, disabled }: { choices?: WorkFenceChoice[]; assetKey: string; value: string; onChange: (id: string) => void; disabled?: boolean }) {
  const [kind, id] = assetKey.split(':');
  const visible = kind === 'VEHICLE' ? choices.filter(fence => fence.vehicleIds.includes(Number(id))) : [];
  if (!visible.length && !value) return null;
  return <label className="block text-sm font-semibold">Ranh giới vị trí làm việc (tùy chọn)<SelectText aria-label="Ranh giới vị trí làm việc" className="mt-1 min-h-11 w-full rounded-xl border bg-white p-2 text-base sm:text-sm" value={value} onChange={onChange} disabled={disabled}><option value="">Không đối chiếu vị trí GPS</option>{visible.map(fence => <option key={fence.id} value={fence.id}>{fence.name}</option>)}{value && !visible.some(fence => fence.id === value) && <option value={value}>Ranh giới đã lưu trong nhật ký</option>}</SelectText><span className="mt-1 block font-normal text-slate-500">Ranh giới vùng được lưu để đối chiếu với hành trình GPS.</span></label>;
}
