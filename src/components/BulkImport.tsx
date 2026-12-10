import React, { useEffect, useRef, useState } from 'react';
import { Loader2, X, ChevronDown, ChevronUp } from 'lucide-react';
import type { ExpenseCategory, ExpenseItem } from '../types/expense';
import { parseReceiptWithAi, resizeForAi } from '../utils/ocrParser';
import { getReportMonth } from '../utils/storage';
import { classifyBulk, dupKey, BULK_STATUS_LABEL, DUP_WARNING } from '../utils/bulkClassify';
import type { BulkStatus } from '../utils/bulkClassify';
import { createExpense, uploadReceiptImage } from '../api/expenseApi';
import { CATEGORIES } from './ExpenseForm';

interface Row {
  key: string;
  file: File;
  preview: string;   // 화면 표시용 objectURL
  aiImage: string;   // 업로드 실패 시 대신 저장할 축소본
  status: BulkStatus | 'saved' | 'save-error';
  include: boolean;
  open: boolean;     // 사진 크게 보기
  storeName: string;
  date: string;
  time: string;
  amount: string;
  category: ExpenseCategory;
  items: string;
  purpose: string;
  quantity: number;
}

interface BulkImportProps {
  files: File[];
  existing: ExpenseItem[];
  onSaved: (item: ExpenseItem) => void;
  onClose: () => void;
}

// 무료 Gemini 한도(분당 약 15회)를 넘지 않도록 사진 한 장당 최소 4초 간격
const MIN_GAP_MS = 4000;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const won = (n: number) => `₩${n.toLocaleString('ko-KR')}`;
const toAmount = (s: string) => Number(String(s).replace(/[^0-9]/g, '')) || 0;

const STATUS_COLOR: Record<Row['status'], string> = {
  ok: '#0052ff',
  dup: '#b45309',
  'other-month': '#64748b',
  'not-receipt': '#64748b',
  failed: '#cf202f',
  saved: '#00a35c',
  'save-error': '#cf202f',
};

export const BulkImport: React.FC<BulkImportProps> = ({ files, existing, onSaved, onClose }) => {
  const period = getReportMonth('');
  const [rows, setRows] = useState<Row[]>([]);
  const [done, setDone] = useState(0);
  const [saving, setSaving] = useState(false);
  const [showExcluded, setShowExcluded] = useState(false);
  const rowsRef = useRef<Row[]>([]);
  rowsRef.current = rows;

  const analyzing = done < files.length;

  useEffect(() => {
    let cancelled = false;
    const seen = new Set(existing.map(dupKey));

    (async () => {
      for (const [i, file] of files.entries()) {
        if (cancelled) return;
        const started = Date.now();
        const preview = URL.createObjectURL(file);
        let aiImage = '';
        let parsed = null;
        try {
          aiImage = await resizeForAi(preview);
          parsed = await parseReceiptWithAi(aiImage);
          // 한도 초과 등 일시 실패는 잠시 쉬고 한 번 더
          if (!parsed && !cancelled) {
            await sleep(10000);
            parsed = await parseReceiptWithAi(aiImage);
          }
        } catch {
          // 읽을 수 없는 이미지 → 인식 실패로 표시
        }
        if (cancelled) return;

        const status = classifyBulk(parsed, period, getReportMonth, seen);
        if (status === 'ok' && parsed) seen.add(dupKey(parsed));

        const row: Row = {
          key: `${i}_${file.name}`,
          file, preview, aiImage, status,
          include: status === 'ok',
          open: false,
          storeName: parsed?.storeName ?? '',
          date: parsed?.date ?? '',
          time: parsed?.time ?? '12:00',
          amount: parsed?.amount ? String(parsed.amount) : '',
          category: parsed?.category ?? '기타/일반지출',
          items: parsed?.items ?? '',
          purpose: parsed?.purpose ?? '',
          quantity: parsed?.quantity ?? 1,
        };
        setRows(prev => [...prev, row]);
        setDone(i + 1);

        const wait = MIN_GAP_MS - (Date.now() - started);
        if (wait > 0 && i < files.length - 1) await sleep(wait);
      }
    })();

    return () => {
      cancelled = true;
      rowsRef.current.forEach(r => URL.revokeObjectURL(r.preview));
    };
    // files는 이 화면이 열릴 때 한 번만 분석
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 수정한 값 기준으로도 기존 내역과 겹치는지 바로 경고
  const existingKeys = new Set(existing.map(dupKey));
  const isDup = (r: Row) => existingKeys.has(dupKey({ ...r, amount: toAmount(r.amount) }));

  const update = (key: string, patch: Partial<Row>) =>
    setRows(prev => prev.map(r => (r.key === key ? { ...r, ...patch } : r)));

  const selected = rows.filter(r => r.include && r.status !== 'saved');
  const invalid = selected.filter(r => !r.storeName.trim() || !toAmount(r.amount) || !r.date);
  const total = selected.reduce((s, r) => s + toAmount(r.amount), 0);
  // 체크를 바꿔도 카드가 위아래로 튀지 않도록 처음 판정 기준으로만 나눔
  const isMain = (r: Row) => r.status === 'ok' || r.status === 'saved' || r.status === 'save-error';
  const main = rows.filter(isMain);
  const excluded = rows.filter(r => !isMain(r));

  const saveAll = async () => {
    setSaving(true);
    for (const r of selected) {
      try {
        const uploaded = await uploadReceiptImage(r.file);
        const created = await createExpense({
          storeName: r.storeName.trim(),
          date: r.date,
          time: r.time || '12:00',
          items: r.items.trim() || `${r.storeName.trim()} 결제`,
          quantity: r.quantity || 1,
          amount: toAmount(r.amount),
          category: r.category,
          purpose: r.purpose.trim() || '사용 목적 미기입',
          note: '',
          receiptImage: uploaded || r.aiImage || undefined,
          directedBy: 'none',
        });
        onSaved(created);
        update(r.key, { status: 'saved', include: false });
      } catch (err) {
        console.error('일괄 등록 실패:', err);
        update(r.key, { status: 'save-error' });
      }
    }
    setSaving(false);
    // 모두 성공했으면 닫기, 실패가 있으면 남겨서 다시 시도할 수 있게
    if (!rowsRef.current.some(r => r.status === 'save-error')) onClose();
  };

  const card = (r: Row) => (
    <div key={r.key} className="sc-card" style={{ opacity: r.include || r.status === 'saved' ? 1 : 0.75 }}>
      <div className="sc-card-body" style={{ padding: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={r.include}
              disabled={saving || r.status === 'saved'}
              onChange={e => update(r.key, { include: e.target.checked })}
              style={{ width: 22, height: 22, accentColor: '#0052ff', flex: '0 0 auto' }}
            />
            <span style={{ fontSize: 14, fontWeight: 600 }}>{r.include ? '등록' : '제외'}</span>
          </label>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#fff', background: STATUS_COLOR[r.status], padding: '3px 8px', borderRadius: 999 }}>
            {r.status === 'saved' ? '등록 완료' : r.status === 'save-error' ? '등록 실패 · 다시 시도' : BULK_STATUS_LABEL[r.status]}
          </span>
        </div>

        {r.status !== 'saved' && isDup(r) && (
          <div role="alert" style={{ fontSize: 13, fontWeight: 600, color: '#b45309', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: 10, padding: '8px 10px', marginBottom: 12 }}>
            ⚠️ {DUP_WARNING}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: r.open ? '1fr' : '84px minmax(0, 1fr)', gap: 12 }}>
          <button
            type="button"
            onClick={() => update(r.key, { open: !r.open })}
            aria-label={r.open ? '사진 작게 보기' : '사진 크게 보기'}
            style={{ padding: 0, border: '1px solid var(--line)', borderRadius: 10, background: '#000', overflow: 'hidden', alignSelf: 'start', cursor: 'zoom-in' }}
          >
            <img
              src={r.preview}
              alt={`${r.storeName || r.file.name} 영수증`}
              style={{ display: 'block', width: '100%', height: r.open ? 'auto' : 112, maxHeight: r.open ? '70vh' : undefined, objectFit: r.open ? 'contain' : 'cover' }}
            />
          </button>

          <div className="sc-stack-sm" style={{ minWidth: 0 }}>
            <input className="sc-input" aria-label="결제처" placeholder="결제처" value={r.storeName}
              onChange={e => update(r.key, { storeName: e.target.value })} />
            <input className="sc-input sc-input-amount" aria-label="금액" placeholder="금액" inputMode="numeric"
              value={r.amount ? toAmount(r.amount).toLocaleString('ko-KR') : ''}
              onChange={e => update(r.key, { amount: e.target.value })} />
          </div>
        </div>

        <div className="sc-stack-sm" style={{ marginTop: 10 }}>
          <div className="sc-row2">
            <input className="sc-input sc-input-date" type="date" aria-label="날짜" value={r.date} style={{ minWidth: 0 }}
              onChange={e => update(r.key, { date: e.target.value })} />
            <input className="sc-input" type="time" aria-label="시간" value={r.time} style={{ minWidth: 0 }}
              onChange={e => update(r.key, { time: e.target.value })} />
          </div>
          <select className="sc-input" aria-label="카테고리" value={r.category}
            onChange={e => update(r.key, { category: e.target.value as ExpenseCategory })}>
            {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <div className="sc-row2">
            <input className="sc-input" aria-label="품목" placeholder="품목" value={r.items}
              onChange={e => update(r.key, { items: e.target.value })} />
            <input className="sc-input" aria-label="사용 목적" placeholder="사용 목적" value={r.purpose}
              onChange={e => update(r.key, { purpose: e.target.value })} />
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="sc-overlay">
      <div className="sc-sheet" style={{ background: 'var(--surface)', paddingBottom: 110 }}>
        <div className="sc-sheet-bar" style={{ background: '#fff' }}>
          <div style={{ minWidth: 0 }}>
            <div className="sc-sheet-bar-title">영수증 여러 장 정리</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              {Number(period.slice(5))}월 결산분 · 사진 {files.length}장
            </div>
          </div>
          <button type="button" className="sc-icon-btn" aria-label="닫기" onClick={onClose} disabled={saving}>
            <X size={20} strokeWidth={2} />
          </button>
        </div>

        <div className="sc-page sc-stack" style={{ paddingTop: 14, maxWidth: 720 }}>
          {analyzing && (
            <div className="sc-notice" role="status">
              <Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} />
              <div style={{ flex: 1 }}>
                AI가 영수증·결제 캡처를 찾는 중입니다 ({done}/{files.length})
                <div style={{ height: 6, background: '#e2e5ea', borderRadius: 3, marginTop: 8 }}>
                  <div style={{ height: 6, width: `${(done / files.length) * 100}%`, background: 'var(--blue)', borderRadius: 3, transition: 'width .3s' }} />
                </div>
              </div>
            </div>
          )}

          {!analyzing && main.length === 0 && (
            <div className="sc-notice">이번 결산월에 새로 등록할 영수증이 없습니다. 아래 제외된 사진을 확인해 보세요.</div>
          )}

          {main.map(card)}

          {excluded.length > 0 && (
            <>
              <button type="button" className="sc-btn sc-btn-soft sc-btn-block" onClick={() => setShowExcluded(v => !v)}>
                {showExcluded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                제외된 사진 {excluded.length}장 {showExcluded ? '접기' : '보기'}
              </button>
              {showExcluded && excluded.map(card)}
            </>
          )}
        </div>

        <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 20, background: '#fff', borderTop: '1px solid var(--line)', padding: '12px 16px calc(12px + env(safe-area-inset-bottom, 0px))' }}>
          <div style={{ maxWidth: 720, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0, fontSize: 13, color: 'var(--muted)' }}>
              선택 {selected.length}건 · <b style={{ color: 'var(--ink)' }}>{won(total)}</b>
              {invalid.length > 0 && <div style={{ color: 'var(--danger)' }}>{invalid.length}건: 결제처·금액·날짜를 채워 주세요</div>}
            </div>
            <button
              type="button"
              className="sc-btn sc-btn-primary"
              disabled={analyzing || saving || selected.length === 0 || invalid.length > 0}
              onClick={saveAll}
            >
              {saving ? <Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} /> : null}
              {saving ? '등록 중…' : `${selected.length}건 등록`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
