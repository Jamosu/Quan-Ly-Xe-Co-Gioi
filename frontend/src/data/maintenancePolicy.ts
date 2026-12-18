// Quy định bảo dưỡng MMTB/PTVC THACO AGRI, trang 2–4, ngày 24/07/2023.
export const POLICY_HOURS = [50, 250, 500, 750, 1000, 1250, 1500, 1750, 2000];
export const POLICY_KM = [500, 5000, 10000, 15000, 20000, 25000, 30000, 35000, 40000];
const all = Array.from({ length: 9 }, (_, index) => index);
const operations = { I: 'Kiểm tra', A: 'Hiệu chỉnh', C: 'Vệ sinh', R: 'Thay thế', T: 'Siết chặt', L: 'Bôi trơn', Re: 'Đảo lốp' };
const tasks: [string, string, number[], keyof typeof operations][] = [
  ['1.1', 'Tổng quan, rò rỉ/mức dầu, nhiên liệu và khí nén', all, 'I'],
  ['1.2', 'Vị trí vú mỡ, khớp, trục các đăng, truyền động, lái và gầm', all, 'I'],
  ['2.1', 'Lọc thô/lọc tinh không khí', [2, 4, 6, 8], 'R'],
  ['2.2', 'Nhớt động cơ', all, 'R'],
  ['2.3', 'Lọc nhớt', [0, 2, 4, 6], 'R'],
  ['2.4', 'Lọc nhiên liệu tinh/thô', [1, 3, 5, 7], 'R'],
  ['2.5', 'Thiết bị lọc tách nước nhiên liệu/khí nén', [8], 'R'],
  ['2.6', 'Dung dịch nước làm mát động cơ', [8], 'R'],
  ['2.7', 'Kim phun, buồng đốt', [8], 'C'],
  ['2.7', 'Khe hở xupap', [8], 'A'],
  ['3.1', 'Nhớt thủy lực', [8], 'R'],
  ['3.2', 'Bộ lọc nhớt thủy lực', [4, 8], 'R'],
  ['4.1', 'Đèn, còi, đèn báo, đồng hồ và gạt rửa kính', all, 'I'],
  ['4.2', 'Mực nước/điện áp ắc-quy và dây nối', all, 'I'],
  ['4.3', 'Chổi than máy phát, máy khởi động', [8], 'C'],
  ['4.3', 'Chổi than máy phát, máy khởi động', [8], 'R'],
  ['4.4', 'Lọc gió điều hòa', [7], 'R'],
  ['5.1', 'Nhớt cầu (hộp trục bánh xe)', [6], 'R'],
  ['5.2', 'Nhớt hộp số', [6], 'R'],
  ['5.3', 'Moay-ơ, ga lê bánh xích và bánh phôn', [4, 8], 'L'],
  ['5.4', 'Má phanh, guốc phanh', all.slice(0, 8), 'I'],
  ['5.4', 'Má phanh, guốc phanh', [8], 'R'],
  ['5.5', 'Độ căng và hư hỏng dây curoa', all, 'I'],
  ['5.6', 'Dầu thắng, dầu ly hợp, dầu trợ lực lái', all.slice(0, 8), 'I'],
  ['5.6', 'Dầu thắng, dầu ly hợp, dầu trợ lực lái', [8], 'R'],
  ['5.7', 'Hành trình, độ rơ bàn đạp phanh, ly hợp, ga', all, 'I'],
  ['5.8', 'Nhíp, bầu hơi, giảm sóc, cao su, thanh cân bằng, rotuyn', all, 'I'],
  ['5.9', 'Lốp xe', [4, 8], 'Re'],
  ['5.10', 'Đai ốc bánh xe', all, 'T'],
  ['5.11', 'Lốp xe, mâm bánh xe', all, 'I'],
  ['5.12', 'Áp suất hơi lốp xe', all, 'A'],
];
export const POLICY_DAILY_CHECKLIST = Object.fromEntries([
  'Kiểm tra tổng quan, rò rỉ/mức dầu, nhiên liệu, khí nén',
  'Kiểm tra vị trí bôi trơn; bôi trơn mỗi 3 ngày hoạt động',
  'Kiểm tra lọc thô/lọc tinh không khí', 'Kiểm tra lọc nhiên liệu tinh/thô',
  'Kiểm tra thiết bị lọc tách nước nhiên liệu/khí nén', 'Kiểm tra dung dịch nước làm mát',
].map((name) => [name, false]));
export const policyChecklist = (index: number): Record<string, boolean> => Object.fromEntries(tasks.filter(([, , indexes]) => indexes.includes(index)).map(([code, name, , action]) => [`${code} · ${operations[action]} · ${name}`, false]));
