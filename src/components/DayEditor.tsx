import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { AvailabilityRow, AvailabilityStatus } from '../lib/freeCount'
import { useLanguage, type Language } from '../lib/theme'
import { ALL_DAY, formatTime, isValidRange, PRESETS } from '../lib/timeRanges'
import type { TimeRange } from '../lib/timeRanges'

export type AvailabilityEdit = Omit<AvailabilityRow, 'member_id' | 'date'>

export const STATUS_LABELS = {
  free: { vi: 'Rảnh', en: 'Free' },
  busy: { vi: 'Bận', en: 'Busy' },
  unsure: { vi: 'Chưa chắc', en: 'Unsure' },
} as const satisfies Record<AvailabilityStatus, { vi: string; en: string }>

export const STATUS_OPTIONS = Object.keys(STATUS_LABELS) as AvailabilityStatus[]

const SCOPE_LABELS = {
  all: { vi: 'Cả ngày', en: 'All day' },
  preset: { vi: 'Theo buổi', en: 'Presets' },
  custom: { vi: 'Tùy chỉnh', en: 'Custom' },
} as const

type Scope = keyof typeof SCOPE_LABELS
const SCOPES = Object.keys(SCOPE_LABELS) as Scope[]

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

function describeBlock(block: EditBlock, language: Language) {
  const status = STATUS_LABELS[block.status][language]
  const ranges = block.scope === 'all'
    ? SCOPE_LABELS.all[language]
    : block.rows.map((row) => {
      const preset = matchingPreset(row)
      if (preset) return language === 'vi' ? preset.label : preset.labelEn
      return `${row.start_time}–${row.end_time}`
    }).join(', ')
  return `${status} · ${ranges}`
}

export default function DayEditor({ dates, dateLabel, initialRows, onChange }: DayEditorProps) {
  const { language, t } = useLanguage()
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
      {isRange && <p className="mt-0.5 text-xs text-[var(--muted)]">{t(`${dates.length} ngày đã chọn`, `${dates.length} days selected`)}</p>}

      {!isRange && blocks.length > 0 && (
        <div role="group" className="mt-3 flex flex-wrap gap-1.5" aria-label={t('Khung giờ đã đặt', 'Marked time ranges')}>
          {blocks.map((block) => (
            <button
              type="button"
              key={`${block.status}-${block.scope}`}
              aria-pressed={equalRows(draftRows, block.rows)}
              className="flex min-h-11 max-w-full items-center gap-1.5 rounded-xl border border-[var(--line)] px-2.5 text-left text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--surface-soft)] aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)] sm:min-h-9"
              disabled={saving}
              onClick={() => setDraft(createDraft(rows, block))}
            >
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: `var(--${block.status})` }} aria-hidden="true" />
              {describeBlock(block, language)}
            </button>
          ))}
        </div>
      )}

      <fieldset className="mt-4 min-w-0" disabled={saving}>
        <legend className="mb-1.5 text-sm font-medium">{t('Trạng thái', 'Availability')}</legend>
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--line)]">
          {STATUS_OPTIONS.map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={draft.status === value}
              className="flex min-h-11 items-center justify-center gap-1.5 bg-[var(--surface)] px-1 text-xs font-medium transition-colors hover:bg-[var(--surface-soft)] focus-visible:outline-offset-[-2px] aria-pressed:bg-[var(--status-bg)] aria-pressed:text-[var(--status-color)] sm:text-sm"
              style={{ '--status-color': `var(--${value})`, '--status-bg': `var(--${value}-soft)` } as CSSProperties}
              onClick={() => updateDraft({ ...draft, status: value })}
            >
              <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-color)]" aria-hidden="true" />
              {STATUS_LABELS[value][language]}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-4 min-w-0" disabled={saving}>
        <legend className="mb-1.5 text-sm font-medium">{t('Khung giờ', 'Time range')}</legend>
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--line)]">
          {SCOPES.map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={draft.scope === value}
              onClick={() => draft.scope !== value && updateDraft({ ...draft, scope: value })}
              className="min-h-11 bg-[var(--surface)] px-1 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--surface-soft)] focus-visible:outline-offset-[-2px] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)] sm:text-sm"
            >
              {SCOPE_LABELS[value][language]}
            </button>
          ))}
        </div>
        {draft.scope === 'preset' && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {PRESETS.map(({ id, label, labelEn, start_time, end_time }) => (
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
                  <span className="block text-xs font-medium">{t(label, labelEn)}</span>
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
                    {field === 'start_time' ? t('Từ', 'From') : t('Đến', 'To')}
                    <select
                      className="field mt-1 w-full min-w-0 px-2 tabular-nums sm:text-sm"
                      aria-label={field === 'start_time'
                        ? t(`Bắt đầu khung giờ ${index + 1}`, `Start of time range ${index + 1}`)
                        : t(`Kết thúc khung giờ ${index + 1}`, `End of time range ${index + 1}`)}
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
                  aria-label={t(`Xóa khung giờ ${index + 1}`, `Remove time range ${index + 1}`)}
                  onClick={() => {
                    const custom = draft.custom.filter((_, itemIndex) => itemIndex !== index)
                    updateDraft({ ...draft, custom: custom.length ? custom : [EMPTY_RANGE] }, true)
                  }}
                >
                  ×
                </button>
              </div>
            ))}
            {ranges === null && (
              <p className="text-xs text-[var(--busy)]">
                {t('Chọn đủ hai mốc giờ, với giờ kết thúc sau giờ bắt đầu.', 'Choose a start and end time. The end time must be later.')}
              </p>
            )}
            <button
              type="button"
              className="min-h-11 rounded-lg text-sm font-medium text-[var(--accent)] hover:underline"
              onClick={() => setDraft({ ...draft, custom: [...draft.custom, EMPTY_RANGE] })}
            >
              {t('+ Thêm khoảng giờ', '+ Add time range')}
            </button>
          </div>
        )}
      </fieldset>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
        <div className="text-xs text-[var(--muted)]" aria-live="polite">
          {saveState === 'idle' && hasChanges && t('Chưa lưu', 'Unsaved changes')}
          {saving && t('Đang lưu…', 'Saving…')}
          {saveState === 'saved' && t('Đã lưu thay đổi', 'Changes saved')}
          {saveState === 'error' && <span className="text-[var(--busy)]">{t('Chưa lưu được. Hãy thử lại.', 'Could not save. Try again.')}</span>}
        </div>
        <div className="ml-auto flex items-center gap-3">
          {hasCurrentBlock && (
            <button type="button" className="min-h-11 text-xs font-medium text-[var(--muted)] hover:text-[var(--busy)]" disabled={saving} onClick={removeCurrentBlock}>
              {t('Bỏ đánh dấu', 'Clear status')}
            </button>
          )}
          <button type="button" className="button button-primary" disabled={!canSave} onClick={() => void save()}>
            {t('Lưu', 'Save')}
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
          {t('+ Thêm trạng thái khác', '+ Add another status')}
        </button>
      )}
    </section>
  )
}
