import type { ParsedResult } from './ocrParser';

/** 일괄 정리에서 사진 한 장의 판정 결과 */
export type BulkStatus = 'ok' | 'dup' | 'other-month' | 'not-receipt' | 'failed';

export const BULK_STATUS_LABEL: Record<BulkStatus, string> = {
  ok: '등록 예정',
  dup: '중복 · 이미 등록됨',
  'other-month': '이번 결산월 아님',
  'not-receipt': '영수증·결제내역 아님',
  failed: '인식 실패',
};

/** 거래처 비교용: (주)·주식회사·띄어쓰기·기호 차이는 같은 곳으로 봄 */
const normStore = (s: string) =>
  s.toLowerCase().replace(/\(주\)|㈜|주식회사|유한회사/g, '').replace(/[^0-9a-z가-힣]/g, '');

/** 중복 판단 기준: 같은 날짜 + 시간 + 금액 + 거래처 */
export const dupKey = (e: { date: string; time: string; amount: number; storeName: string }) =>
  `${e.date}|${e.time}|${e.amount}|${normStore(e.storeName)}`;

export const DUP_WARNING = '같은 날짜·시간·금액·거래처로 이미 등록된 내역이 있습니다.';

/**
 * AI 인식 결과를 판정한다.
 * seen: 이미 등록된 내역과, 이번 묶음에서 앞서 '등록 예정'이 된 사진의 dupKey
 */
export function classifyBulk(
  parsed: ParsedResult | null,
  period: string,
  reportMonthOf: (date: string) => string,
  seen: Set<string>
): BulkStatus {
  if (!parsed) return 'failed';
  if (parsed.isReceipt === false) return 'not-receipt';
  if (!parsed.amount) return 'failed';
  if (reportMonthOf(parsed.date) !== period) return 'other-month';
  if (seen.has(dupKey(parsed))) return 'dup';
  return 'ok';
}
