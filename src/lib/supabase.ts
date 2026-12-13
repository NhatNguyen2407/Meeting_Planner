import type { SupabaseClient } from '@supabase/supabase-js'
import type { Availability, Group, GroupData, HangoutEvent, Member, Profile, RSVP } from './storage'

type Table<T> = {
  Row: { [Key in keyof T]: T[Key] }
  Insert: { [Key in keyof T]: T[Key] }
  Update: Partial<T>
  Relationships: []
}

type Database = {
  public: {
    Tables: {
      groups: Table<Group>
      members: Table<Member>
      availability: Table<Availability>
      events: Table<HangoutEvent>
      rsvps: Table<RSVP>
    }
    Views: {}
    Functions: {
      load_group: { Args: { p_group_id: string }; Returns: GroupData | null }
      register_profile: { Args: { p_profile_id: string; p_username: string }; Returns: Profile }
      recover_profile: { Args: Record<never, never>; Returns: Profile | null }
      delete_profile: { Args: { p_username: string }; Returns: boolean }
      submit_feedback: { Args: { p_id: string; p_category: string; p_message: string }; Returns: boolean }
      group_tools: { Args: { p_action: string; p_data: Record<string, unknown> }; Returns: unknown }
      set_group_archived: { Args: { p_group_id: string; p_archived: boolean }; Returns: Group }
      replace_availability: {
        Args: {
          p_member_id: string
          p_dates: readonly string[]
          p_ranges: readonly Omit<Availability, 'member_id' | 'date'>[]
        }
        Returns: undefined
      }
    }
  }
}

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? ''
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? ''

export const isLocalMode = !url || !anonKey

export function calendarUrl(token: string) {
  if (isLocalMode || !/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid subscription')
  const feed = new URL('/rest/v1/rpc/planner_calendar', url)
  feed.searchParams.set('access', token)
  feed.searchParams.set('apikey', anonKey)
  return feed.href
}

interface ProfileHeaders {
  id: string
  key: string
}

let scopedClient: {
  groupId: string | undefined
  profileId: string | undefined
  profileKey: string | undefined
  client: SupabaseClient<Database>
} | undefined

export async function supabaseForGroup(groupId?: string, profile?: ProfileHeaders | null) {
  const { createClient } = await import('@supabase/supabase-js')
  if (!scopedClient || scopedClient.groupId !== groupId || scopedClient.profileId !== profile?.id || scopedClient.profileKey !== profile?.key) {
    const headers: Record<string, string> = {}
    if (groupId) headers['x-hangout-group'] = groupId
    if (profile) {
      headers['x-hangout-profile-id'] = profile.id
      headers['x-hangout-profile-key'] = profile.key
    }
    scopedClient = {
      groupId,
      profileId: profile?.id,
      profileKey: profile?.key,
      client: createClient<Database>(url, anonKey, {
        accessToken: async () => null,
        global: { headers },
      }),
    }
  }
  return scopedClient.client
}
