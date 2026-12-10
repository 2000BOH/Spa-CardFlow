import type { ParsedResult } from './ocrParser';

/** 일괄 정리에서 사진 한 장의 판정 결과 */
export type BulkStatus = 'ok' | 'dup' | 'other-month' | 'not-receipt' | 'failed';

export const BULK_STATUS_LABEL: Record<BulkStatus, string> = {
  ok: '등록 예정',
  dup: '이미 등록됨',
  'other-month': '이번 결산월 아님',
  'not-receipt': '영수증 아님',
  failed: '인식 실패',
};

/** 중복 판단 기준: 같은 날짜 + 같은 금액 (상호명은 인식 편차가 커서 제외) */
export const dupKey = (date: string, amount: number) => `${date}|${amount}`;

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
  if (seen.has(dupKey(parsed.date, parsed.amount))) return 'dup';
  return 'ok';
}
