import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { AvailabilityRow, AvailabilityStatus } from '../lib/freeCount'
import { ALL_DAY, formatTime, isValidRange, PRESETS } from '../lib/timeRanges'
import type { TimeRange } from '../lib/timeRanges'

export type AvailabilityEdit = Omit<AvailabilityRow, 'member_id' | 'date'>

export const STATUS_OPTIONS = [
  { value: 'free', label: 'Rảnh' },
  { value: 'busy', label: 'Bận' },
  { value: 'unsure', label: 'Chưa chắc' },
] as const

const SCOPES = [
  { value: 'all', label: 'Cả ngày' },
  { value: 'preset', label: 'Theo buổi' },
  { value: 'custom', label: 'Tùy chỉnh' },
] as const

type Scope = typeof SCOPES[number]['value']
type PresetId = typeof PRESETS[number]['id']
type SaveState = 'idle' | 'saving' | 'saved' | 'error'

type EditBlock = {
  status: AvailabilityStatus
  scope: Scope
  rows: AvailabilityEdit[]
}

type Draft = {
  status: AvailabilityStatus | null
  scope: Scope
  presets: PresetId[]
  custom: TimeRange[]
  baseline: AvailabilityEdit[]
}

type DayEditorProps = {
  dates: string[]
  dateLabel: string
  initialRows: AvailabilityEdit[]
  onChange: (dates: string[], ranges: AvailabilityEdit[]) => Promise<void>
}

const HOURS = Array.from({ length: 97 }, (_, index) => formatTime(index * 15))
const EMPTY_RANGE: TimeRange = { start_time: '', end_time: '' }

function windowKey(range: TimeRange) {
  return `${range.start_time}-${range.end_time}`
}

function rowKey(row: AvailabilityEdit) {
  return `${windowKey(row)}-${row.status}`
}

function matchingPreset(range: TimeRange) {
  return PRESETS.find((preset) => windowKey(preset) === windowKey(range))
}

function groupRows(rows: AvailabilityEdit[]) {
  const blocks = new Map<string, EditBlock>()

  for (const row of rows) {
    let scope: Scope = 'custom'
    if (windowKey(row) === windowKey(ALL_DAY)) scope = 'all'
    else if (matchingPreset(row)) scope = 'preset'

    const key = `${scope}-${row.status}`
    const block = blocks.get(key)
    if (block) block.rows.push(row)
    else blocks.set(key, { status: row.status, scope, rows: [row] })
  }

  return [...blocks.values()]
}

function createDraft(rows: AvailabilityEdit[], block?: EditBlock, scope: Scope = 'all'): Draft {
  if (!block) return { status: null, scope, presets: [], custom: [EMPTY_RANGE], baseline: rows }

  const editedKeys = new Set(block.rows.map(rowKey))
  return {
    status: block.status,
    scope: block.scope,
    presets: block.rows.flatMap((row) => matchingPreset(row)?.id ?? []),
    custom: block.scope === 'custom' ? block.rows : [EMPTY_RANGE],
    baseline: rows.filter((row) => !editedKeys.has(rowKey(row))),
  }
}

function draftRanges(draft: Draft): TimeRange[] | null {
  if (draft.scope === 'all') return [ALL_DAY]

  if (draft.scope === 'preset') {
    return PRESETS.filter((preset) => draft.presets.includes(preset.id))
  }

  const custom = draft.custom.filter((range) => range.start_time || range.end_time)
  return custom.every(isValidRange) ? custom : null
}

function equalRows(left: AvailabilityEdit[], right: AvailabilityEdit[]) {
  const rightKeys = new Set(right.map(rowKey))
  return left.length === right.length && left.every((row) => rightKeys.has(rowKey(row)))
}

function describeBlock(block: EditBlock) {
  const status = STATUS_OPTIONS.find(({ value }) => value === block.status)?.label
  const ranges = block.scope === 'all'
    ? 'Cả ngày'
    : block.rows.map((row) => matchingPreset(row)?.label ?? `${row.start_time}–${row.end_time}`).join(', ')
  return `${status} · ${ranges}`
}

export default function DayEditor({ dates, dateLabel, initialRows, onChange }: DayEditorProps) {
  const isRange = dates.length > 1
  const [rows, setRows] = useState(initialRows)
  const [draft, setDraft] = useState(() => createDraft(initialRows, groupRows(initialRows)[0]))
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const saveVersion = useRef(0)
  const lastSavedRows = useRef(initialRows)
  const blocks = groupRows(rows)
  const ranges = draftRanges(draft)
  const blockStatus = draft.status
  const draftRows = blockStatus && ranges
    ? ranges.map(({ start_time, end_time }) => ({ start_time, end_time, status: blockStatus }))
    : []
  const hasCurrentBlock = rows.some((row) => !draft.baseline.some((baseRow) => rowKey(baseRow) === rowKey(row)))

  useEffect(() => {
    if (isRange || equalRows(lastSavedRows.current, initialRows)) return
    lastSavedRows.current = initialRows
    if (saveState === 'saving' || saveState === 'error' || equalRows(rows, initialRows)) return

    setRows(initialRows)
    setDraft(createDraft(initialRows, groupRows(initialRows)[0]))
  }, [initialRows, isRange, rows, saveState])

  async function persist(nextRows: AvailabilityEdit[]) {
    const version = ++saveVersion.current
    setRows(nextRows)
    setSaveState('saving')

    try {
      await onChange(dates, nextRows)
      if (saveVersion.current === version) setSaveState('saved')
    } catch {
      if (saveVersion.current === version) setSaveState('error')
    }
  }

  function updateDraft(next: Draft, allowEmpty = false) {
    setDraft(next)
    const status = next.status
    const windows = draftRanges(next)
    if (!status || !windows || (!allowEmpty && windows.length === 0)) return

    const nextByKey = new Map(next.baseline.map((row) => [rowKey(row), row]))
    for (const { start_time, end_time } of windows) {
      const row = { start_time, end_time, status }
      nextByKey.set(rowKey(row), row)
    }

    const nextRows = [...nextByKey.values()]
    if (!equalRows(rows, nextRows) || saveState === 'error') void persist(nextRows)
  }

  function removeCurrentBlock() {
    setDraft(createDraft(draft.baseline))
    void persist(draft.baseline)
  }

  return (
    <section className="panel min-w-0 p-5 sm:p-6" aria-labelledby="day-editor-heading">
      <p className="mb-2 text-xs font-semibold tracking-wider text-[var(--accent)] uppercase">
        {isRange ? `${dates.length} ngày đã chọn` : 'Ngày đã chọn'}
      </p>
      <h3 id="day-editor-heading" className="text-lg font-bold capitalize sm:text-xl">{dateLabel}</h3>

      {!isRange && blocks.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2" aria-label="Khung giờ đã đặt">
          {blocks.map((block) => (
            <button
              type="button"
              key={`${block.status}-${block.scope}`}
              aria-pressed={equalRows(draftRows, block.rows)}
              className="min-h-10 rounded-full border border-[var(--line)] px-3 text-xs font-semibold text-[var(--muted)] transition hover:border-[var(--accent)] aria-pressed:border-[var(--accent)] aria-pressed:text-[var(--accent)]"
              onClick={() => setDraft(createDraft(rows, block))}
            >
              {describeBlock(block)}
            </button>
          ))}
        </div>
      )}

      <fieldset className="mt-5 min-w-0">
        <legend className="mb-2 text-sm font-semibold">Trạng thái</legend>
        <div className="grid grid-cols-3 gap-2">
          {STATUS_OPTIONS.map(({ value, label }) => (
            <button
              type="button"
              key={value}
              aria-pressed={draft.status === value}
              className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] px-1 text-xs font-semibold transition hover:border-[var(--status-color)] aria-pressed:border-[var(--status-color)] aria-pressed:bg-[var(--status-bg)] aria-pressed:text-[var(--status-color)] sm:text-sm"
              style={{ '--status-color': `var(--${value})`, '--status-bg': `var(--${value}-soft)` } as CSSProperties}
              onClick={() => updateDraft({ ...draft, status: value })}
            >
              <span className="size-2 shrink-0 rounded-full bg-[var(--status-color)]" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-5 min-w-0">
        <legend className="mb-2 text-sm font-semibold">Khung giờ</legend>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--surface-soft)] p-1">
          {SCOPES.map(({ value, label }) => (
            <button
              type="button"
              key={value}
              aria-pressed={draft.scope === value}
              onClick={() => draft.scope !== value && updateDraft({ ...draft, scope: value })}
              className="min-h-10 rounded-lg px-1 text-xs font-semibold text-[var(--muted)] aria-pressed:bg-[var(--surface)] aria-pressed:text-[var(--accent)] aria-pressed:shadow-sm sm:text-sm"
            >
              {label}
            </button>
          ))}
        </div>
        {draft.scope === 'preset' && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {PRESETS.map(({ id, label, start_time, end_time }) => (
              <label key={id} className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-[var(--line)] px-2.5 has-checked:border-[var(--accent)] has-checked:bg-[var(--accent-soft)]">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-[var(--accent)]"
                  checked={draft.presets.includes(id)}
                  onChange={(event) => {
                    const presets = event.target.checked
                      ? [...draft.presets, id]
                      : draft.presets.filter((preset) => preset !== id)
                    updateDraft({ ...draft, presets }, true)
                  }}
                />
                <span>
                  <span className="block text-xs font-semibold">{label}</span>
                  <span className="block text-[11px] whitespace-nowrap text-[var(--muted)]">{start_time}–{end_time}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        {draft.scope === 'custom' && (
          <div className="mt-3 space-y-2">
            {draft.custom.map((range, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                {(['start_time', 'end_time'] as const).map((field) => (
                  <label key={field} className="min-w-0 text-xs font-semibold text-[var(--muted)]">
                    {field === 'start_time' ? 'Từ' : 'Đến'}
                    <select
                      className="field mt-1 w-full min-w-0"
                      aria-label={`${field === 'start_time' ? 'Bắt đầu' : 'Kết thúc'} khung giờ ${index + 1}`}
                      aria-invalid={Boolean(range.start_time && range.end_time && !isValidRange(range))}
                      value={range[field]}
                      onChange={(event) => updateDraft({
                        ...draft,
                        custom: draft.custom.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: event.target.value } : item),
                      }, true)}
                    >
                      <option value="">--:--</option>
                      {(field === 'start_time' ? HOURS.slice(0, -1) : HOURS.slice(1)).map((hour) => (
                        <option key={hour} value={hour}>{hour}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <button
                  type="button"
                  className="min-h-11 min-w-10 rounded-lg text-xl text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--busy)]"
                  aria-label={`Xóa khung giờ ${index + 1}`}
                  onClick={() => {
                    const custom = draft.custom.filter((_, itemIndex) => itemIndex !== index)
                    updateDraft({ ...draft, custom: custom.length ? custom : [EMPTY_RANGE] }, true)
                  }}
                >
                  ×
                </button>
              </div>
            ))}
            {ranges === null && <p className="text-xs text-[var(--busy)]">Chọn đủ hai mốc giờ, với giờ kết thúc sau giờ bắt đầu.</p>}
            <button
              type="button"
              className="min-h-10 rounded-lg text-sm font-semibold text-[var(--accent)] hover:underline"
              onClick={() => setDraft({ ...draft, custom: [...draft.custom, EMPTY_RANGE] })}
            >
              + Thêm khoảng giờ
            </button>
          </div>
        )}
      </fieldset>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--line)] pt-3">
        <div className="text-xs text-[var(--muted)]" aria-live="polite">
          {saveState === 'idle' && 'Tự động lưu thay đổi'}
          {saveState === 'saving' && 'Đang lưu…'}
          {saveState === 'saved' && 'Đã lưu thay đổi'}
          {saveState === 'error' && (
            <span className="text-[var(--busy)]">
              Chưa lưu được.{' '}
              <button type="button" className="min-h-10 font-semibold underline" onClick={() => void persist(rows)}>Thử lại</button>
            </span>
          )}
        </div>
        {hasCurrentBlock && (
          <button type="button" className="min-h-10 text-xs font-semibold text-[var(--muted)] hover:text-[var(--busy)]" onClick={removeCurrentBlock}>
            Bỏ đánh dấu
          </button>
        )}
      </div>

      {!isRange && rows.length > 0 && (
        <button
          type="button"
          className="button mt-2 w-full text-sm"
          onClick={() => setDraft(createDraft(rows, undefined, 'preset'))}
        >
          + Thêm trạng thái khác
        </button>
      )}
    </section>
  )
}
