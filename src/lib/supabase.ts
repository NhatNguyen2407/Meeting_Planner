import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Availability, Group, GroupData, HangoutEvent, Member, RSVP } from './storage'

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

let scopedClient: { groupId: string; client: SupabaseClient<Database> } | undefined

export function supabaseForGroup(groupId: string) {
  if (scopedClient?.groupId !== groupId) {
    scopedClient = {
      groupId,
      client: createClient<Database>(url, anonKey, {
        accessToken: async () => null,
        global: { headers: { 'x-hangout-group': groupId } },
      }),
    }
  }
  return scopedClient.client
}
