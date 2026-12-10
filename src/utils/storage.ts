import type { BudgetSummary, ExpenseItem } from '../types/expense';
import { isDirectedExpense } from '../types/expense';
import { INITIAL_EXPENSES, INITIAL_MONTHLY_BUDGET, PREV_MONTH_SPEND } from '../data/mockExpenses';

/* 샘플 데이터가 남아 있던 이전 저장소(v1)를 버리기 위해 키를 v2로 올림 */
const STORAGE_KEY = 'blue_ocean_card_expenses_v2';
const BUDGET_KEY = 'blue_ocean_card_budget_v2';

export function getStoredExpenses(): ExpenseItem[] {
  const data = localStorage.getItem(STORAGE_KEY);
  if (!data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_EXPENSES));
    return INITIAL_EXPENSES;
  }
  try {
    return JSON.parse(data);
  } catch (e) {
    console.error('Failed to parse expenses', e);
    return INITIAL_EXPENSES;
  }
}

export function saveExpenses(expenses: ExpenseItem[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(expenses));
}

export function getMonthlyBudget(): number {
  const budget = localStorage.getItem(BUDGET_KEY);
  return budget ? parseInt(budget, 10) : INITIAL_MONTHLY_BUDGET;
}

export function setMonthlyBudget(value: number): void {
  localStorage.setItem(BUDGET_KEY, String(value));
}

/**
 * 결산월 계산: 매월 15일에 결산. 16일 이후 거래는 다음 달 결산으로 분류.
 * 예) 9/1~9/15 → 9월 결산, 9/16~10/15 → 10월 결산
 */
export function getReportMonth(dateStr: string): string {
  // 날짜 문자열이 없거나 유효하지 않으면 현재 날짜 기준으로 처리
  const d = dateStr ? new Date(dateStr) : new Date();
  if (isNaN(d.getTime())) return getReportMonth('');
  let year = d.getFullYear();
  let month = d.getMonth() + 1;
  // 16일 이후부터 다음 달 결산 (15일 당일은 이번 달 결산에 포함)
  if (d.getDate() > 15) {
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function calculateBudgetSummary(expenses: ExpenseItem[]): BudgetSummary {
  const monthlyBudget = getMonthlyBudget();

  // 개인 사용 vs 임원 지시 사용 분리 계산
  let personalSpend = 0;
  let directedSpend = 0;
  let directedCount = 0;
  let ceoSpend = 0;
  let chairmanSpend = 0;

  for (const item of expenses) {
    if (isDirectedExpense(item)) {
      directedSpend += item.amount;
      directedCount += 1;
      if (item.directedBy === 'ceo') ceoSpend += item.amount;
      if (item.directedBy === 'chairman') chairmanSpend += item.amount;
    } else {
      personalSpend += item.amount;
    }
  }

  const currentSpend = personalSpend + directedSpend;
  // 남은 한도는 개인 사용분만 기준 (임원 지시 사용은 한도 별도)
  const remainingBudget = monthlyBudget - personalSpend;

  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth();

  let closing = new Date(year, month, 15);
  if (today.getDate() > 15) closing = new Date(year, month + 1, 15);

  const daysUntilClosing = Math.max(
    0,
    Math.ceil((closing.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
  );
  const closingDateStr = `${closing.getFullYear()}.${String(closing.getMonth() + 1).padStart(2, '0')}.15`;

  const prevMonthSpend = PREV_MONTH_SPEND;
  const spendDiff = currentSpend - prevMonthSpend;
  const spendDiffPercent = prevMonthSpend > 0 ? Math.round((spendDiff / prevMonthSpend) * 100) : 0;

  return {
    monthlyBudget,
    currentSpend,
    personalSpend,
    directedSpend,
    directedCount,
    ceoSpend,
    chairmanSpend,
    remainingBudget,
    daysUntilClosing,
    closingDateStr,
    prevMonthSpend,
    spendDiff,
    spendDiffPercent
  };
}

