import type { AvailabilityRow } from './freeCount'
import { calendarUrl, isLocalMode, supabaseForGroup } from './supabase'
import { formatDate, parseDate } from './timeRanges'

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

export type PlanPreview = {
  region: 'VN' | 'INTL'
  period: 'monthly' | 'yearly'
  start: string
  endsOn?: string
}

export type Feedback = {
  id: string
  category: 'praise' | 'problem' | 'idea' | 'bug'
  message: string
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

export type BoardTheme = 'plum' | 'jade' | 'blue' | 'rose' | 'clay'
export type Currency = 'VND' | 'USD'
type BoardKind = 'place' | 'goal' | 'match' | 'poll' | 'expense' | 'memory' | 'trip' | 'series'
type ItemDetails = {
  map?: string | null
  cost?: number
  options?: string[]
  people?: string[]
  amount?: number
  currency?: Currency
  event_ids?: string[]
}
export type BoardItem = {
  id: string
  owner_id: string
  title: string
  kind: BoardKind
  done_at: string | null
  event_id: string | null
  photo: boolean
  details: ItemDetails
  voters: number
  mine: number[] | null
  counts: number[]
}
export type Board = {
  level: 'pilot' | 'plus' | 'trip' | 'free'
  theme: BoardTheme
  feed: boolean
  private_schedule: boolean
  members: { id: string; free_until: string | null; recap: boolean }[]
  items: BoardItem[]
}
type NewItem = ItemDetails & {
  kind: BoardKind
  title: string
  id?: string
  event_id?: string
  jpeg?: string
  events?: (EventInput & { id: string })[]
}
export type ToolAction =
  | { action: 'read' | 'stop' | 'revoke' }
  | { action: 'free'; minutes: number }
  | { action: 'privacy'; private_schedule?: boolean; recap?: boolean }
  | { action: 'feed'; token: string }
  | { action: 'theme'; theme: BoardTheme }
  | { action: 'add' } & NewItem
  | { action: 'remove'; id: string }
  | { action: 'done'; id: string; done: boolean }
  | { action: 'vote'; id: string; choices: number[] }

type LocalBoard = Pick<Board, 'theme' | 'members' | 'items'> & {
  ballots: Record<string, Record<string, number[]>>
  photos: Record<string, string>
  hidden: string[]
}
type LocalGroup = GroupData & { board?: LocalBoard }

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
const planKey = (id: string) => `${currentProfileKey}:${id}:preview`
const draftKey = (id: string) => `${currentProfileKey}:${id}:feedback`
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
  if (sessionProfile) return sessionProfile
  try {
    const stored = localStorage.getItem(currentProfileKey)
    if (stored) {
      const profile = JSON.parse(stored) as ProfileCredentials | null
      if (profile && uuidPattern.test(profile.id) && profileKeyPattern.test(profile.key) && usernamePattern.test(profile.username)) {
        return profile
      }
    }
  } catch {}
  return null
}

function requireProfile(): ProfileCredentials {
  const profile = readProfile()
  if (!profile) throw new Error('Cần có biệt danh.')
  return profile
}

function rememberProfile(profile: ProfileCredentials): Profile {
  try {
    localStorage.setItem(currentProfileKey, JSON.stringify(profile))
    sessionProfile = null
  } catch {
    sessionProfile = profile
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

function readLocalGroup(groupId: string): LocalGroup | null {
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
  update: (data: LocalGroup) => T,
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

function emptyLocalBoard(): LocalBoard {
  return { items: [], members: [], ballots: {}, hidden: [], photos: {}, theme: 'plum' }
}

function localView(board: LocalBoard, me: string): Board {
  return {
    level: 'pilot', theme: board.theme, feed: false, private_schedule: board.hidden.includes(me),
    members: board.members.map((m) => ({
      ...m, free_until: m.free_until && Date.parse(m.free_until) > Date.now() ? m.free_until : null,
    })),
    items: board.items.map((item) => {
      const ballots = board.ballots[item.id] ?? {}
      const mine = ballots[me] ?? null
      const votes = Object.values(ballots)
      const counts = (item.details.options ?? []).map((_, i) => item.kind === 'match'
        ? Number(mine !== null && votes.length >= 2 && votes.every((answers) => answers.includes(i)))
        : votes.filter((answers) => answers.includes(i)).length)
      return { ...item, counts, mine, voters: votes.length }
    }),
  }
}

function removeLocalItems(board: LocalBoard, remove: (item: BoardItem) => boolean) {
  board.items = board.items.filter((item) => {
    if (!remove(item)) return true
    delete board.ballots[item.id]
    delete board.photos[item.id]
    return false
  })
}

function localTools(data: LocalGroup, profileId: string, cmd: ToolAction): Board {
  const me = data.members.find((m) => m.profile_id === profileId)?.id
  if (!me) throw new Error(missingMember)
  const board = data.board ??= emptyLocalBoard()
  const invalid = () => new Error('Invalid group action')
  switch (cmd.action) {
    case 'read': break
    case 'free':
    case 'stop':
    case 'privacy': {
      let entry = board.members.find((m) => m.id === me)
      if (!entry) {
        entry = { id: me, free_until: null, recap: false }
        board.members.push(entry)
      }
      if (cmd.action === 'privacy') {
        entry.recap = cmd.recap ?? entry.recap
        if (cmd.private_schedule != null) {
          board.hidden = board.hidden.filter((id) => id !== me)
          if (cmd.private_schedule) board.hidden.push(me)
        }
      } else {
        if (cmd.action === 'free' && ![30, 60, 120, 180].includes(cmd.minutes)) throw invalid()
        entry.free_until = cmd.action === 'free' ? new Date(Date.now() + cmd.minutes * 60_000).toISOString() : null
      }
      break
    }
    case 'theme': board.theme = cmd.theme; break
    case 'add': {
      const { kind, id = crypto.randomUUID(), options, title, cost, map, jpeg, amount, currency } = cmd
      if (!uuidPattern.test(id) || !title.trim() || title.length > 120) throw invalid()
      const existing = board.items.find((i) => i.id === id)
      if (existing) {
        if (existing.owner_id !== me || existing.kind !== kind) throw invalid()
        break
      }
      if (board.items.length >= 500) throw invalid()
      let details: ItemDetails = {}
      if (kind === 'match' || kind === 'poll') {
        if (!options || options.length < 2 || options.length > 10 ||
            options.some((v) => !v.trim() || v.length > 80) ||
            new Set(options.map((v) => v.trim().toLowerCase())).size !== options.length) throw invalid()
        details = { options }
      } else if (kind === 'expense') {
        const people = [...new Set(cmd.people)].sort()
        if (!people.length || people.length > 100 || people.some((id) => !data.members.some((m) => m.id === id)) ||
          !amount || !Number.isSafeInteger(amount) || amount < 1 || amount >= 1e12 || !currency || !['VND','USD'].includes(currency)) throw invalid()
        details = { amount, currency, people }
      } else if (kind === 'memory') {
        if (!data.events.some((e) => e.id === cmd.event_id) || board.items.filter((item) => item.kind === 'memory').length >= 100) throw invalid()
        if (jpeg && (!jpeg.startsWith('/9j/') || jpeg.length > 200000)) throw invalid()
        if (jpeg) board.photos[id] = jpeg
      } else if (kind === 'place') {
        if (cost == null || ![0, 1, 2].includes(cost) || (map && !/^https?:\/\/[^/\s@\\]+/i.test(map))) throw invalid()
        details = { cost, map }
      } else if (kind === 'series' || kind === 'trip') {
        const events = cmd.events ?? []
        const ids = new Set(data.events.map((e) => e.id))
        if (events.length < 2 || events.length > 21) throw invalid()
        for (const e of events) {
          if (!e.title.trim() || ids.has(e.id) || !uuidPattern.test(e.id) || (e.end_time && e.start_time >= e.end_time)) throw invalid()
          ids.add(e.id)
          data.events.push({ ...e, group_id: data.group.id })
        }
        details = { event_ids: events.map((e) => e.id) }
      }
      board.items.unshift({
        id, owner_id: me, kind, title: title.trim(), details, done_at: null,
        event_id: cmd.event_id ?? null, photo: Boolean(jpeg), voters: 0, counts: [], mine: null,
      })
      break
    }
    case 'vote':
    case 'done':
    case 'remove': {
      const item = board.items.find((i) => i.id === cmd.id)
      if (!item) throw invalid()
      if (cmd.action === 'vote') {
        const choices = [...new Set(cmd.choices)].sort((a, b) => a - b)
        if (item.done_at || !item.details.options || (item.kind === 'poll' && choices.length !== 1) ||
          choices.some((n) => !Number.isInteger(n) || !item.details.options?.[n])) throw invalid()
        const ballots = board.ballots[item.id] ??= {}
        ballots[me] = choices
      } else if (cmd.action === 'done') {
        if (!['place','goal'].includes(item.kind) && (!item.details.options || item.owner_id !== me)) throw invalid()
        item.done_at = cmd.done ? item.done_at ?? new Date().toISOString() : null
      } else {
        if (item.owner_id !== me) throw invalid()
        removeLocalItems(board, (entry) => entry.id === item.id)
      }
      break
    }
    default: throw invalid()
  }
  return localView(board, me)
}

function forgetProfile() {
  sessionProfile = null
  try { localStorage.removeItem(currentProfileKey) } catch {}
}

function removeLocalMembership(data: LocalGroup, profileId: string) {
  if (data.group.creator_profile_id === profileId) data.group.creator_profile_id = null
  const me = data.members.find((m) => m.profile_id === profileId)?.id
  if (!me) return
  data.members = data.members.filter((m) => m.id !== me)
  data.availability = data.availability.filter((r) => r.member_id !== me)
  data.rsvps = data.rsvps.filter((r) => r.member_id !== me)
  const board = data.board
  if (board) {
    board.members = board.members.filter((m) => m.id !== me)
    board.hidden = board.hidden.filter((id) => id !== me)
    for (const votes of Object.values(board.ballots)) delete votes[me]
    removeLocalItems(board, (item) => item.owner_id === me)
  }
}

export const storage = {
  isLocal: isLocalMode,
  forgetProfile,

  readPlan(id: string): PlanPreview | null {
    try {
      const plan: PlanPreview | null = JSON.parse(localStorage.getItem(planKey(id)) ?? 'null')
      if (plan && ['VN', 'INTL'].includes(plan.region) && ['monthly', 'yearly'].includes(plan.period)
        && Number.isFinite(+parseDate(plan.start)) && (plan.endsOn === undefined ||
          (Number.isFinite(+parseDate(plan.endsOn)) && plan.endsOn > formatDate(new Date())))) return plan
    } catch {}
    return null
  },

  savePlan(id: string, plan: PlanPreview) {
    if (requireProfile().id !== id) throw new InvalidProfileCodeError()
    localStorage.setItem(planKey(id), JSON.stringify(plan))
  },

  watchPlan(id: string, refresh: () => void) {
    const sync = (event: StorageEvent) => { if (event.key === planKey(id)) refresh() }
    window.addEventListener('storage', sync)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('focus', refresh)
    }
  },

  feedbackDraft(id: string): Feedback | null {
    if (!isLocalMode) return null
    try {
      const draft: Feedback | null = JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null')
      if (draft && ['praise', 'problem', 'idea', 'bug'].includes(draft.category)
        && typeof draft.message === 'string' && uuidPattern.test(draft.id)) return draft
    } catch {}
    return null
  },

  async sendFeedback(id: string, draft: Feedback) {
    const profile = requireProfile()
    if (profile.id !== id) throw new InvalidProfileCodeError()
    const message = draft.message.trim()
    if (!message || message.length > 1500) throw new Error('Invalid feedback')
    if (isLocalMode) {
      localStorage.setItem(draftKey(id), JSON.stringify({ ...draft, message }))
      return 'draft'
    }
    const client = await supabaseForGroup(undefined, profile)
    const result = await client.rpc('submit_feedback', {p_id: draft.id, p_category: draft.category, p_message: message})
    if (result.error || result.data === null) throw new Error('Feedback failed')
    return result.data ? 'sent' : 'limited'
  },

  async deleteProfile(username: string) {
    const profile = requireProfile()
    if (username !== profile.username) throw new InvalidProfileCodeError()
    if (isLocalMode) {
      for (const group of await storage.getMyGroups()) {
        await editLocalGroup(group.id, (data) => removeLocalMembership(data, profile.id), true)
        storage.setPerson(group.id, null)
      }
      localStorage.setItem(localProfilesKey, JSON.stringify(readLocalProfiles().filter((p) => p.id !== profile.id)))
    } else {
      const client = await supabaseForGroup(undefined, profile)
      const result = await client.rpc('delete_profile', { p_username: username })
      if (!checkResult(result, missingMember)) throw new Error(missingMember)
    }
    try {
      localStorage.removeItem(planKey(profile.id))
      localStorage.removeItem(draftKey(profile.id))
    } catch {}
    forgetProfile()
  },

  async tools(groupId: string, command: ToolAction = { action: 'read' }): Promise<Board> {
    const profile = requireProfile()
    const cmd = command.action === 'add' ? { ...command, id: command.id ?? crypto.randomUUID() } : command
    if (isLocalMode) {
      if (cmd.action === 'read') {
        const group = readLocalGroup(groupId)
        if (!group) throw new Error(missingGroup)
        return localTools(group, profile.id, cmd)
      }
      return editLocalGroup(groupId, (data) => localTools(data, profile.id, cmd), ['privacy','stop'].includes(cmd.action))
    }
    const { action, ...payload } = cmd
    const client = await supabaseForGroup(groupId, profile)
    const result = await client.rpc('group_tools', { p_action: action, p_data: payload })
    return checkResult(result, missingGroup) as Board
  },

  async calendarFeed(groupId: string): Promise<{ url: string; board: Board }> {
    const token = hex(crypto.getRandomValues(new Uint8Array(32)))
    const url = calendarUrl(token)
    const board = await storage.tools(groupId, { action: 'feed', token })
    return { url, board }
  },

  async photo(groupId: string, id: string) {
    const profile = requireProfile()
    if (isLocalMode) {
      const data = readLocalGroup(groupId)
      if (!data?.members.some((m) => m.profile_id === profile.id)) throw new Error(missingMember)
      return data.board?.photos[id] ?? null
    }
    const client = await supabaseForGroup(groupId, profile)
    const result = await client.rpc('group_tools', { p_action: 'photo', p_data: { id } })
    return (checkResult(result, missingEvent) as { jpeg: string } | null)?.jpeg ?? null
  },

  getProfile(): Profile | null {
    const profile = readProfile()
    return profile ? publicProfile(profile) : null
  },

  watchProfile(changed: (profile: Profile | null) => void) {
    const sync = (event: StorageEvent) => {
      if (event.key !== null && event.key !== currentProfileKey) return
      sessionProfile = null
      changed(storage.getProfile())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  },

  getProfileCode(expectedId: string): string | null {
    const profile = readProfile()
    return profile?.id === expectedId ? `${profile.id}.${profile.key}` : null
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
      const client = await supabaseForGroup(undefined, credentials)
      const result = await client.rpc('register_profile', { p_profile_id: id, p_username: username })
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
      const client = await supabaseForGroup(undefined, credentials)
      const result = await client.rpc('recover_profile')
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

    const client = await supabaseForGroup(undefined, profile)
    const groups: Group[] = []
    const pageSize = 100
    for (;;) {
      const result = await client.from('groups').select('*').order('name').order('id')
        .range(groups.length, groups.length + pageSize - 1)
      const page = checkResult(result, 'Không thể tải danh sách nhóm.') ?? []
      groups.push(...page)
      if (page.length < pageSize) return groups
    }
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
      const client = await supabaseForGroup(group.id, profile)
      const result = await client.from('groups').insert(group)
      checkResult(result, 'Không thể tạo nhóm.')
    }
    return group
  },

  async getGroup(groupId: string): Promise<GroupData | null> {
    if (!uuidPattern.test(groupId)) return null
    if (isLocalMode) {
      const data = readLocalGroup(groupId)
      if (!data) return null
      const { board, ...visible } = data
      const profile = readProfile()
      if (board?.hidden.length && !data.members.some((m) => m.profile_id === profile?.id)) {
        visible.availability = visible.availability.filter((r) => !board.hidden.includes(r.member_id))
      }
      return visible
    }

    const client = await supabaseForGroup(groupId, readProfile())
    const result = await client.rpc('load_group', { p_group_id: groupId })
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

    const client = await supabaseForGroup(groupId, profile)
    const members = client.from('members')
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

    const client = await supabaseForGroup(groupId, profile)
    const result = await client.rpc('set_group_archived', { p_group_id: groupId, p_archived: archived })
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

    const client = await supabaseForGroup(groupId, profile)
    const result = await client.rpc('replace_availability', {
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

    const client = await supabaseForGroup(groupId, profile)
    const events = client.from('events')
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
        if (data.board) removeLocalItems(data.board, (item) => item.event_id === eventId)
      })
      return
    }

    const client = await supabaseForGroup(groupId, profile)
    const result = await client.from('events')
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

    const client = await supabaseForGroup(groupId, profile)
    const result = await client.from('rsvps').upsert(rsvp)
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
    } catch {}
  },
}
