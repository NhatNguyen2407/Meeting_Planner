import type { AvailabilityRow } from './freeCount'
import { isLocalMode, supabaseForGroup } from './supabase'

export interface Group {
  id: string
  name: string
}

export interface Member {
  id: string
  group_id: string
  name: string
  color: string
}

export type Availability = AvailabilityRow
type AvailabilityRange = Omit<Availability, 'member_id' | 'date'>

export interface HangoutEvent {
  id: string
  group_id: string
  title: string
  date: string
  start_time: string
  end_time: string | null
  location: string
  map_link: string | null
  notes: string
}

export type EventInput = Omit<HangoutEvent, 'id' | 'group_id'>

export interface RSVP {
  event_id: string
  member_id: string
  response: 'going' | 'maybe' | 'cant'
}

export interface GroupData {
  group: Group
  members: Member[]
  availability: Availability[]
  events: HangoutEvent[]
  rsvps: RSVP[]
}

const palette = [
  '#157f67', '#aa5537', '#5546a5', '#1c72a1', '#a83b68', '#788228',
  '#a3641b', '#3457a6', '#9946a1', '#297c79', '#ad4544', '#5f7454',
]
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const missingGroup = 'Không tìm thấy nhóm.'
const missingMember = 'Không tìm thấy thành viên.'
const missingEvent = 'Không tìm thấy cuộc hẹn.'

function groupKey(groupId: string) {
  return `hangout-planner:group:${groupId}`
}

function personKey(groupId: string) {
  return `hangout-planner:person:${groupId}`
}

function readLocalGroup(groupId: string): GroupData | null {
  const value = localStorage.getItem(groupKey(groupId))
  return value === null ? null : JSON.parse(value) as GroupData
}

async function editLocalGroup<T>(groupId: string, update: (data: GroupData) => T): Promise<T> {
  const key = groupKey(groupId)
  const apply = () => {
    const data = readLocalGroup(groupId)
    if (!data) throw new Error(missingGroup)
    const result = update(data)
    localStorage.setItem(key, JSON.stringify(data))
    return result
  }

  return navigator.locks ? navigator.locks.request(key, apply) : apply()
}

function nextColor(members: readonly Pick<Member, 'color'>[]): string {
  const used = new Set(members.map(({ color }) => color))
  return palette.find((color) => !used.has(color)) ?? palette[members.length % palette.length]
}

function checkResult<T>(result: { data: T; error: unknown }, message: string): T {
  if (result.error) throw new Error(message, { cause: result.error })
  return result.data
}

export const storage = {
  isLocal: isLocalMode,

  async createGroup(name: string): Promise<Group> {
    const group = { id: crypto.randomUUID(), name: name.trim() }
    if (!group.name) throw new Error('Nhập tên nhóm.')

    if (isLocalMode) {
      const data: GroupData = { group, members: [], availability: [], events: [], rsvps: [] }
      localStorage.setItem(groupKey(group.id), JSON.stringify(data))
    } else {
      const result = await supabaseForGroup(group.id).from('groups').insert(group)
      checkResult(result, 'Không thể tạo nhóm.')
    }
    return group
  },

  async getGroup(groupId: string): Promise<GroupData | null> {
    if (!uuidPattern.test(groupId)) return null
    if (isLocalMode) return readLocalGroup(groupId)

    const result = await supabaseForGroup(groupId).rpc('load_group', { p_group_id: groupId })
    return checkResult(result, 'Không thể tải thông tin nhóm.') as GroupData | null
  },

  async addMember(groupId: string, name: string): Promise<Member> {
    const trimmedName = name.trim()
    if (!trimmedName) throw new Error('Nhập tên thành viên.')
    const record = { id: crypto.randomUUID(), group_id: groupId, name: trimmedName }

    if (isLocalMode) {
      return editLocalGroup(groupId, (data) => {
        const member = { ...record, color: nextColor(data.members) }
        data.members.push(member)
        return member
      })
    }

    const client = supabaseForGroup(groupId)
    const colors = await client.from('members').select('color').eq('group_id', groupId)
    const member = { ...record, color: nextColor(checkResult(colors, 'Không thể tải thành viên.') ?? []) }
    const result = await client.from('members').insert(member)
    checkResult(result, 'Không thể thêm thành viên.')
    return member
  },

  async replaceAvailability(
    groupId: string,
    memberId: string,
    dates: readonly string[],
    ranges: readonly AvailabilityRange[],
  ): Promise<void> {
    if (isLocalMode) {
      await editLocalGroup(groupId, (data) => {
        if (!data.members.some(({ id }) => id === memberId)) throw new Error(missingMember)
        const changedDates = new Set(dates)
        data.availability = data.availability.filter((row) =>
          row.member_id !== memberId || !changedDates.has(row.date),
        )
        for (const date of changedDates) {
          for (const range of ranges) {
            data.availability.push({ ...range, member_id: memberId, date })
          }
        }
      })
      return
    }

    const result = await supabaseForGroup(groupId).rpc('replace_availability', {
      p_member_id: memberId,
      p_dates: dates,
      p_ranges: ranges,
    })
    checkResult(result, 'Không thể lưu lịch rảnh.')
  },

  async saveEvent(groupId: string, input: EventInput, eventId?: string): Promise<HangoutEvent> {
    const event = { ...input, id: eventId ?? crypto.randomUUID(), group_id: groupId }
    if (isLocalMode) {
      return editLocalGroup(groupId, (data) => {
        if (!eventId) {
          data.events.push(event)
        } else {
          const index = data.events.findIndex(({ id }) => id === eventId)
          if (index === -1) throw new Error(missingEvent)
          data.events[index] = event
        }
        return event
      })
    }

    const events = supabaseForGroup(groupId).from('events')
    const result = eventId
      ? await events.update(input).eq('id', eventId).eq('group_id', groupId).select().maybeSingle()
      : await events.insert(event).select().single()
    const saved = checkResult(result, 'Không thể lưu cuộc hẹn.')
    if (!saved) throw new Error(missingEvent)
    return saved as HangoutEvent
  },

  async deleteEvent(groupId: string, eventId: string): Promise<void> {
    if (isLocalMode) {
      await editLocalGroup(groupId, (data) => {
        data.events = data.events.filter(({ id }) => id !== eventId)
        data.rsvps = data.rsvps.filter(({ event_id }) => event_id !== eventId)
      })
      return
    }

    const result = await supabaseForGroup(groupId).from('events')
      .delete().eq('id', eventId).eq('group_id', groupId)
    checkResult(result, 'Không thể xóa cuộc hẹn.')
  },

  async setRsvp(groupId: string, eventId: string, memberId: string, response: RSVP['response']): Promise<RSVP> {
    const rsvp = { event_id: eventId, member_id: memberId, response }
    if (isLocalMode) {
      return editLocalGroup(groupId, (data) => {
        if (!data.events.some(({ id }) => id === eventId)) throw new Error(missingEvent)
        if (!data.members.some(({ id }) => id === memberId)) throw new Error(missingMember)

        data.rsvps = data.rsvps.filter(({ event_id, member_id }) =>
          event_id !== eventId || member_id !== memberId,
        )
        data.rsvps.push(rsvp)
        return rsvp
      })
    }

    const result = await supabaseForGroup(groupId).from('rsvps').upsert(rsvp)
    checkResult(result, 'Không thể lưu phản hồi.')
    return rsvp
  },

  getPerson(groupId: string): string | null {
    try {
      return localStorage.getItem(personKey(groupId))
    } catch {
      return null
    }
  },

  setPerson(groupId: string, personId: string | null): void {
    const key = personKey(groupId)
    try {
      if (personId === null) {
        localStorage.removeItem(key)
      } else {
        localStorage.setItem(key, personId)
      }
    } catch {
      // A browser that blocks localStorage can still choose a person for this visit.
    }
  },
}
