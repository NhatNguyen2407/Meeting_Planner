import type { AvailabilityRow } from './freeCount'
import { isLocalMode, supabaseForGroup } from './supabase'

export interface Group {
  id: string
  name: string
  creator_profile_id: string | null
  archived_at: string | null
}

export interface Profile {
  id: string
  username: string
}

export interface Member {
  id: string
  group_id: string
  name: string
  color: string
  profile_id: string | null
  username: string | null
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

interface ProfileCredentials extends Profile {
  key: string
}

interface LocalProfile extends Profile {
  keyHash: string
}

const palette = [
  '#157f67', '#aa5537', '#5546a5', '#1c72a1', '#a83b68', '#788228',
  '#a3641b', '#3457a6', '#9946a1', '#297c79', '#ad4544', '#5f7454',
]
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const profileKeyPattern = /^[a-f0-9]{64}$/
const usernamePattern = /^[a-z0-9_.]{3,24}$/
const localProfilesKey = 'hangout-planner:profiles'
const currentProfileKey = `hangout-planner:profile:${isLocalMode ? 'local' : 'supabase'}`
const groupPrefix = 'hangout-planner:group:'
const missingGroup = 'Không tìm thấy nhóm.'
const missingMember = 'Không tìm thấy thành viên.'
const missingEvent = 'Không tìm thấy cuộc hẹn.'
let sessionProfile: ProfileCredentials | null = null

export class NicknameTakenError extends Error {}
export class InvalidProfileCodeError extends Error {}

export function normalizeUsername(username: string): string {
  return username.trim().replace(/^@/, '').toLowerCase()
}

export function isValidUsername(username: string): boolean {
  return usernamePattern.test(normalizeUsername(username))
}

function publicProfile({ id, username }: Profile): Profile {
  return { id, username }
}

function readProfile(): ProfileCredentials | null {
  try {
    const stored = localStorage.getItem(currentProfileKey)
    if (stored) {
      const profile = JSON.parse(stored) as ProfileCredentials | null
      if (profile && uuidPattern.test(profile.id) && profileKeyPattern.test(profile.key) && usernamePattern.test(profile.username)) {
        return profile
      }
    }
  } catch {
    // A profile can still be used for this visit if the browser blocks localStorage.
  }
  return sessionProfile
}

function requireProfile(): ProfileCredentials {
  const profile = readProfile()
  if (!profile) throw new Error('Cần có biệt danh.')
  return profile
}

function rememberProfile(profile: ProfileCredentials): Profile {
  sessionProfile = profile
  try {
    localStorage.setItem(currentProfileKey, JSON.stringify(profile))
  } catch {
    // The recovery code remains available in this visit.
  }
  return publicProfile(profile)
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function hashProfileKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return hex(new Uint8Array(digest))
}

function readLocalProfiles(): LocalProfile[] {
  const stored = localStorage.getItem(localProfilesKey)
  return stored ? JSON.parse(stored) as LocalProfile[] : []
}

function groupKey(groupId: string) {
  return `${groupPrefix}${groupId}`
}

function personKey(groupId: string) {
  return `hangout-planner:person:${groupId}`
}

function readLocalGroup(groupId: string): GroupData | null {
  const value = localStorage.getItem(groupKey(groupId))
  if (value === null) return null
  const data = JSON.parse(value) as GroupData
  data.group.creator_profile_id ??= null
  data.group.archived_at ??= null
  data.members = data.members.map((member) => ({
    ...member,
    profile_id: member.profile_id ?? null,
    username: member.username ?? null,
  }))
  return data
}

async function editLocalGroup<T>(
  groupId: string,
  update: (data: GroupData) => T,
  allowArchived = false,
): Promise<T> {
  const key = groupKey(groupId)
  const apply = () => {
    const data = readLocalGroup(groupId)
    if (!data) throw new Error(missingGroup)
    if (data.group.archived_at && !allowArchived) throw new Error('Nhóm đã được lưu trữ.')
    const result = update(data)
    localStorage.setItem(key, JSON.stringify(data))
    return result
  }

  return navigator.locks ? navigator.locks.request(key, apply) : apply()
}

function belongsToGroup(data: GroupData, profileId: string): boolean {
  return data.group.creator_profile_id === profileId || data.members.some((member) => member.profile_id === profileId)
}

function requireGroupMember(data: GroupData, profileId: string): void {
  if (!belongsToGroup(data, profileId)) throw new Error(missingMember)
}

function requireOwnMember(data: GroupData, profileId: string, memberId: string): void {
  if (!data.members.some((member) => member.id === memberId && member.profile_id === profileId)) {
    throw new Error(missingMember)
  }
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

  getProfile(): Profile | null {
    const profile = readProfile()
    return profile ? publicProfile(profile) : null
  },

  getProfileCode(): string | null {
    const profile = readProfile()
    return profile ? `${profile.id}.${profile.key}` : null
  },

  async registerProfile(value: string): Promise<Profile> {
    const username = normalizeUsername(value)
    if (!usernamePattern.test(username)) throw new Error('Biệt danh không hợp lệ.')
    const id = crypto.randomUUID()
    const key = hex(crypto.getRandomValues(new Uint8Array(32)))
    const credentials = { id, username, key }

    if (isLocalMode) {
      const keyHash = await hashProfileKey(key)
      const register = () => {
        const profiles = readLocalProfiles()
        if (profiles.some((profile) => profile.username === username)) throw new NicknameTakenError()
        profiles.push({ id, username, keyHash })
        localStorage.setItem(localProfilesKey, JSON.stringify(profiles))
      }
      if (navigator.locks) {
        await navigator.locks.request(localProfilesKey, register)
      } else {
        register()
      }
    } else {
      const result = await supabaseForGroup(undefined, credentials)
        .rpc('register_profile', { p_profile_id: id, p_username: username })
      if (result.error?.code === '23505') throw new NicknameTakenError()
      checkResult(result, 'Không thể tạo biệt danh.')
    }

    return rememberProfile(credentials)
  },

  async recoverProfile(code: string): Promise<Profile> {
    const [id, key, extra] = code.trim().toLowerCase().split('.')
    if (!uuidPattern.test(id) || !profileKeyPattern.test(key) || extra !== undefined) {
      throw new InvalidProfileCodeError()
    }
    const credentials = { id, key }
    let profile: Profile | null
    if (isLocalMode) {
      const keyHash = await hashProfileKey(key)
      profile = readLocalProfiles().find((record) => record.id === id && record.keyHash === keyHash) ?? null
    } else {
      const result = await supabaseForGroup(undefined, credentials).rpc('recover_profile')
      profile = checkResult(result, 'Không thể khôi phục biệt danh.')
    }
    if (!profile) throw new InvalidProfileCodeError()
    return rememberProfile({ ...publicProfile(profile), key })
  },

  async getMyGroups(): Promise<Group[]> {
    const profile = readProfile()
    if (!profile) return []
    if (isLocalMode) {
      const groups: Group[] = []
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index)
        if (!key?.startsWith(groupPrefix)) continue
        const data = readLocalGroup(key.slice(groupPrefix.length))
        if (data && belongsToGroup(data, profile.id)) groups.push(data.group)
      }
      return groups.sort((left, right) => left.name.localeCompare(right.name))
    }

    const result = await supabaseForGroup(undefined, profile).from('groups').select('*').order('name')
    return checkResult(result, 'Không thể tải danh sách nhóm.') ?? []
  },

  async createGroup(name: string): Promise<Group> {
    const profile = requireProfile()
    const group: Group = {
      id: crypto.randomUUID(),
      name: name.trim(),
      creator_profile_id: profile.id,
      archived_at: null,
    }
    if (!group.name) throw new Error('Nhập tên nhóm.')

    if (isLocalMode) {
      const data: GroupData = { group, members: [], availability: [], events: [], rsvps: [] }
      localStorage.setItem(groupKey(group.id), JSON.stringify(data))
    } else {
      const result = await supabaseForGroup(group.id, profile).from('groups').insert(group)
      checkResult(result, 'Không thể tạo nhóm.')
    }
    return group
  },

  async getGroup(groupId: string): Promise<GroupData | null> {
    if (!uuidPattern.test(groupId)) return null
    if (isLocalMode) return readLocalGroup(groupId)

    const result = await supabaseForGroup(groupId, readProfile()).rpc('load_group', { p_group_id: groupId })
    return checkResult(result, 'Không thể tải thông tin nhóm.')
  },

  async addMember(groupId: string, name: string, legacyMemberId?: string): Promise<Member> {
    const profile = requireProfile()
    const trimmedName = name.trim()
    if (!trimmedName) throw new Error('Nhập tên thành viên.')
    const identity = { profile_id: profile.id, username: profile.username }
    const record = { id: crypto.randomUUID(), group_id: groupId, name: trimmedName, ...identity }

    if (isLocalMode) {
      return editLocalGroup(groupId, (data) => {
        const current = data.members.find((member) => member.profile_id === profile.id)
        if (current) return current
        if (legacyMemberId) {
          const legacy = data.members.find((member) => member.id === legacyMemberId && member.profile_id === null)
          if (!legacy) throw new Error(missingMember)
          Object.assign(legacy, identity)
          return legacy
        }
        const member = { ...record, color: nextColor(data.members) }
        data.members.push(member)
        return member
      })
    }

    const members = supabaseForGroup(groupId, profile).from('members')
    const roster = await members.select('*').eq('group_id', groupId)
    const people = checkResult(roster, 'Không thể tải thành viên.') ?? []
    const existing = people.find((member) => member.profile_id === profile.id)
    if (existing) return existing

    const joinedMember = () => members.select('*').eq('group_id', groupId).eq('profile_id', profile.id).maybeSingle()
    const result = legacyMemberId
      ? await members.update(identity).eq('group_id', groupId).eq('id', legacyMemberId)
        .is('profile_id', null).select().maybeSingle()
      : await members.insert({ ...record, color: nextColor(people) }).select().single()
    if (result.error?.code === '23505' || (!result.error && !result.data)) {
      const joined = checkResult(await joinedMember(), 'Không thể tải thành viên.')
      if (joined) return joined
    }
    const member = checkResult(result, 'Không thể thêm thành viên.')
    if (!member) throw new Error(missingMember)
    return member
  },

  async setGroupArchived(groupId: string, archived: boolean): Promise<Group> {
    const profile = requireProfile()
    if (isLocalMode) {
      return editLocalGroup(groupId, (data) => {
        requireGroupMember(data, profile.id)
        data.group.archived_at = archived ? data.group.archived_at ?? new Date().toISOString() : null
        return data.group
      }, true)
    }

    const result = await supabaseForGroup(groupId, profile)
      .rpc('set_group_archived', { p_group_id: groupId, p_archived: archived })
    const group = checkResult(result, 'Không thể cập nhật trạng thái nhóm.')
    if (!group) throw new Error(missingGroup)
    return group
  },

  async replaceAvailability(
    groupId: string,
    memberId: string,
    dates: readonly string[],
    ranges: readonly AvailabilityRange[],
  ): Promise<void> {
    const profile = requireProfile()
    if (isLocalMode) {
      await editLocalGroup(groupId, (data) => {
        requireOwnMember(data, profile.id, memberId)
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

    const result = await supabaseForGroup(groupId, profile).rpc('replace_availability', {
      p_member_id: memberId,
      p_dates: dates,
      p_ranges: ranges,
    })
    checkResult(result, 'Không thể lưu lịch rảnh.')
  },

  async saveEvent(groupId: string, input: EventInput, eventId?: string): Promise<HangoutEvent> {
    const profile = requireProfile()
    const event = { ...input, id: eventId ?? crypto.randomUUID(), group_id: groupId }
    if (isLocalMode) {
      return editLocalGroup(groupId, (data) => {
        requireGroupMember(data, profile.id)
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

    const events = supabaseForGroup(groupId, profile).from('events')
    const result = eventId
      ? await events.update(input).eq('id', eventId).eq('group_id', groupId).select().maybeSingle()
      : await events.insert(event).select().single()
    const saved = checkResult(result, 'Không thể lưu cuộc hẹn.')
    if (!saved) throw new Error(missingEvent)
    return saved
  },

  async deleteEvent(groupId: string, eventId: string): Promise<void> {
    const profile = requireProfile()
    if (isLocalMode) {
      await editLocalGroup(groupId, (data) => {
        requireGroupMember(data, profile.id)
        if (!data.events.some(({ id }) => id === eventId)) throw new Error(missingEvent)
        data.events = data.events.filter(({ id }) => id !== eventId)
        data.rsvps = data.rsvps.filter(({ event_id }) => event_id !== eventId)
      })
      return
    }

    const result = await supabaseForGroup(groupId, profile).from('events')
      .delete().eq('id', eventId).eq('group_id', groupId).select('id').maybeSingle()
    if (!checkResult(result, 'Không thể xóa cuộc hẹn.')) throw new Error(missingEvent)
  },

  async setRsvp(groupId: string, eventId: string, memberId: string, response: RSVP['response']): Promise<RSVP> {
    const profile = requireProfile()
    const rsvp = { event_id: eventId, member_id: memberId, response }
    if (isLocalMode) {
      return editLocalGroup(groupId, (data) => {
        if (!data.events.some(({ id }) => id === eventId)) throw new Error(missingEvent)
        requireOwnMember(data, profile.id, memberId)

        data.rsvps = data.rsvps.filter(({ event_id, member_id }) =>
          event_id !== eventId || member_id !== memberId,
        )
        data.rsvps.push(rsvp)
        return rsvp
      })
    }

    const result = await supabaseForGroup(groupId, profile).from('rsvps').upsert(rsvp)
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
