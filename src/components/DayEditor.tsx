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
  const [savedRows, setSavedRows] = useState(initialRows)
  const [draft, setDraft] = useState(() => createDraft(initialRows, groupRows(initialRows)[0]))
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const seenRows = useRef(initialRows)
  const blocks = groupRows(rows)
  const ranges = draftRanges(draft)
  const blockStatus = draft.status
  const draftRows = blockStatus && ranges
    ? ranges.map(({ start_time, end_time }) => ({ start_time, end_time, status: blockStatus }))
    : []
  const hasCurrentBlock = rows.some((row) => !draft.baseline.some((baseRow) => rowKey(baseRow) === rowKey(row)))
  const hasChanges = !equalRows(rows, savedRows)
  const incomplete = ranges === null || (blockStatus !== null && ranges.length === 0)
  const saving = saveState === 'saving'
  const canSave = hasChanges && !incomplete && !saving

  useEffect(() => {
    if (isRange || hasChanges || incomplete || saving || equalRows(seenRows.current, initialRows)) return
    seenRows.current = initialRows
    if (equalRows(rows, initialRows)) return

    setSavedRows(initialRows)
    setRows(initialRows)
    setDraft(createDraft(initialRows, groupRows(initialRows)[0]))
    setSaveState('idle')
  }, [hasChanges, incomplete, initialRows, isRange, rows, saving])

  async function save() {
    if (!canSave) return
    setSaveState('saving')

    try {
      await onChange(dates, rows)
      setSavedRows(rows)
      setSaveState('saved')
    } catch {
      setSaveState('error')
    }
  }

  function updateDraft(next: Draft, allowEmpty = false) {
    setDraft(next)
    setSaveState('idle')
    const status = next.status
    const windows = draftRanges(next)
    if (!status || !windows || (!allowEmpty && windows.length === 0)) return

    if (windows.length === 0 && hasCurrentBlock) {
      setDraft(createDraft(next.baseline, undefined, next.scope))
    }

    const nextByKey = new Map(next.baseline.map((row) => [rowKey(row), row]))
    for (const { start_time, end_time } of windows) {
      const row = { start_time, end_time, status }
      nextByKey.set(rowKey(row), row)
    }

    setRows([...nextByKey.values()])
  }

  function removeCurrentBlock() {
    setDraft(createDraft(draft.baseline))
    setRows(draft.baseline)
    setSaveState('idle')
  }

  return (
    <section className="panel min-w-0 p-3.5 sm:p-4" aria-labelledby="day-editor-heading">
      <h3 id="day-editor-heading" className="text-base font-semibold first-letter:uppercase">{dateLabel}</h3>
      {isRange && <p className="mt-0.5 text-xs text-[var(--muted)]">{dates.length} ngày đã chọn</p>}

      {!isRange && blocks.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Khung giờ đã đặt">
          {blocks.map((block) => (
            <button
              type="button"
              key={`${block.status}-${block.scope}`}
              aria-pressed={equalRows(draftRows, block.rows)}
              className="min-h-11 rounded-lg border border-[var(--line)] px-2.5 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--surface-soft)] aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)] sm:min-h-9"
              disabled={saving}
              onClick={() => setDraft(createDraft(rows, block))}
            >
              {describeBlock(block)}
            </button>
          ))}
        </div>
      )}

      <fieldset className="mt-4 min-w-0" disabled={saving}>
        <legend className="mb-1.5 text-sm font-medium">Trạng thái</legend>
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--line)]">
          {STATUS_OPTIONS.map(({ value, label }) => (
            <button
              type="button"
              key={value}
              aria-pressed={draft.status === value}
              className="flex min-h-11 items-center justify-center gap-1.5 bg-[var(--surface)] px-1 text-xs font-medium transition-colors hover:bg-[var(--surface-soft)] focus-visible:outline-offset-[-2px] aria-pressed:bg-[var(--status-bg)] aria-pressed:text-[var(--status-color)] sm:text-sm"
              style={{ '--status-color': `var(--${value})`, '--status-bg': `var(--${value}-soft)` } as CSSProperties}
              onClick={() => updateDraft({ ...draft, status: value })}
            >
              <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-color)]" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-4 min-w-0" disabled={saving}>
        <legend className="mb-1.5 text-sm font-medium">Khung giờ</legend>
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--line)]">
          {SCOPES.map(({ value, label }) => (
            <button
              type="button"
              key={value}
              aria-pressed={draft.scope === value}
              onClick={() => draft.scope !== value && updateDraft({ ...draft, scope: value })}
              className="min-h-11 bg-[var(--surface)] px-1 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--surface-soft)] focus-visible:outline-offset-[-2px] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)] sm:text-sm"
            >
              {label}
            </button>
          ))}
        </div>
        {draft.scope === 'preset' && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {PRESETS.map(({ id, label, start_time, end_time }) => (
              <label key={id} className="flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border border-[var(--line)] px-2.5 has-checked:border-[var(--accent)] has-checked:bg-[var(--accent-soft)]">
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
                  <span className="block text-xs font-medium">{label}</span>
                  <span className="block text-[11px] whitespace-nowrap text-[var(--muted)] tabular-nums">{start_time}–{end_time}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        {draft.scope === 'custom' && (
          <div className="mt-2 space-y-2">
            {draft.custom.map((range, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                {(['start_time', 'end_time'] as const).map((field) => (
                  <label key={field} className="min-w-0 text-xs font-medium text-[var(--muted)]">
                    {field === 'start_time' ? 'Từ' : 'Đến'}
                    <select
                      className="field mt-1 w-full min-w-0 px-2 tabular-nums sm:text-sm"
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
                  className="size-11 rounded-lg text-lg text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--busy)]"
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
              className="min-h-11 rounded-lg text-sm font-medium text-[var(--accent)] hover:underline"
              onClick={() => setDraft({ ...draft, custom: [...draft.custom, EMPTY_RANGE] })}
            >
              + Thêm khoảng giờ
            </button>
          </div>
        )}
      </fieldset>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
        <div className="text-xs text-[var(--muted)]" aria-live="polite">
          {saveState === 'idle' && hasChanges && 'Chưa lưu'}
          {saving && 'Đang lưu…'}
          {saveState === 'saved' && 'Đã lưu thay đổi'}
          {saveState === 'error' && <span className="text-[var(--busy)]">Chưa lưu được. Hãy thử lại.</span>}
        </div>
        <div className="ml-auto flex items-center gap-3">
          {hasCurrentBlock && (
            <button type="button" className="min-h-11 text-xs font-medium text-[var(--muted)] hover:text-[var(--busy)]" disabled={saving} onClick={removeCurrentBlock}>
              Bỏ đánh dấu
            </button>
          )}
          <button type="button" className="button button-primary" disabled={!canSave} onClick={() => void save()}>
            Lưu
          </button>
        </div>
      </div>

      {!isRange && rows.length > 0 && (
        <button
          type="button"
          className="button mt-2 w-full text-sm"
          disabled={saving}
          onClick={() => setDraft(createDraft(rows, undefined, 'preset'))}
        >
          + Thêm trạng thái khác
        </button>
      )}
    </section>
  )
}
