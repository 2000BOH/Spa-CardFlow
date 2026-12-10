// 판정 규칙 자체 점검: node src/utils/bulkClassify.check.ts
const assert = { equal: (a: unknown, b: unknown) => { if (a !== b) throw new Error(`${String(a)} !== ${String(b)}`); } };
import { classifyBulk, dupKey } from './bulkClassify.ts';
const rm = (d: string) => { const x = new Date(d); let y = x.getFullYear(), m = x.getMonth() + 1; if (x.getDate() > 15) { m++; if (m > 12) { m = 1; y++; } } return `${y}-${String(m).padStart(2,'0')}`; };
const base = { storeName:'A', date:'2026-12-05', time:'10:00', items:'', quantity:1, amount:10000, category:'기타/일반지출', purpose:'', note:'', isReceipt:true } as any;
const seen = new Set([dupKey({ date:'2026-12-01', time:'11:05', amount:5000, storeName:'(주)아성다이소 영종점' })]);
assert.equal(classifyBulk(null, '2026-12', rm, seen), 'failed');
assert.equal(classifyBulk({ ...base, isReceipt:false }, '2026-12', rm, seen), 'not-receipt');
assert.equal(classifyBulk({ ...base, amount:0 }, '2026-12', rm, seen), 'failed');
assert.equal(classifyBulk({ ...base, date:'2026-11-10' }, '2026-12', rm, seen), 'other-month');
assert.equal(classifyBulk({ ...base, date:'2026-11-20' }, '2026-12', rm, seen), 'ok');   // 11/16~12/15 = 12월 결산
assert.equal(classifyBulk({ ...base, date:'2026-12-01', time:'11:05', amount:5000, storeName:'아성다이소 영종점' }, '2026-12', rm, seen), 'dup'); // (주)·띄어쓰기 차이는 같은 거래처
assert.equal(classifyBulk({ ...base, date:'2026-12-01', time:'15:00', amount:5000, storeName:'아성다이소 영종점' }, '2026-12', rm, seen), 'ok');  // 시간이 다르면 다른 결제
assert.equal(classifyBulk({ ...base, date:'2026-12-01', time:'11:05', amount:5000, storeName:'스타벅스' }, '2026-12', rm, seen), 'ok');          // 거래처가 다르면 다른 결제
assert.equal(classifyBulk(base, '2026-12', rm, seen), 'ok');
console.log('classifyBulk: all assertions passed');
