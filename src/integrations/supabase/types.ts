export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      access_audit_log: {
        Row: {
          access_request_id: string | null
          action: string
          created_at: string
          email: string
          expires_at: string | null
          id: string
          performed_by: string | null
          plan_name: string | null
          preserved_snapshot: Json
          reason: string | null
          user_id: string
        }
        Insert: {
          access_request_id?: string | null
          action: string
          created_at?: string
          email: string
          expires_at?: string | null
          id?: string
          performed_by?: string | null
          plan_name?: string | null
          preserved_snapshot?: Json
          reason?: string | null
          user_id: string
        }
        Update: {
          access_request_id?: string | null
          action?: string
          created_at?: string
          email?: string
          expires_at?: string | null
          id?: string
          performed_by?: string | null
          plan_name?: string | null
          preserved_snapshot?: Json
          reason?: string | null
          user_id?: string
        }
        Relationships: []
      }
      access_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          email: string
          id: string
          owner_notes: string | null
          plan_name: string
          reactivated_at: string | null
          status: string
          subscription_expires_at: string | null
          suspended_at: string | null
          suspension_reason: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          email: string
          id?: string
          owner_notes?: string | null
          plan_name?: string
          reactivated_at?: string | null
          status?: string
          subscription_expires_at?: string | null
          suspended_at?: string | null
          suspension_reason?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          email?: string
          id?: string
          owner_notes?: string | null
          plan_name?: string
          reactivated_at?: string | null
          status?: string
          subscription_expires_at?: string | null
          suspended_at?: string | null
          suspension_reason?: string | null
          user_id?: string
        }
        Relationships: []
      }
      app_owner: {
        Row: {
          singleton: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          singleton?: boolean
          user_id: string
        }
        Update: {
          singleton?: boolean
          user_id?: string
        }
        Relationships: []
      }
      athlete_achievements: {
        Row: {
          achieved_on: string
          athlete_id: string
          course: string
          created_at: string
          distance: number
          id: string
          improvement_ms: number | null
          kind: string
          meet_id: string
          minimum_ms: number | null
          owner_id: string
          previous_ms: number | null
          result_id: string
          standard_key: string
          standard_version_id: string | null
          stroke: number
          time_ms: number
        }
        ComputedFields: never
        Insert: {
          achieved_on: string
          athlete_id: string
          course: string
          created_at?: string
          distance: number
          id?: string
          improvement_ms?: number | null
          kind: string
          meet_id: string
          minimum_ms?: number | null
          owner_id: string
          previous_ms?: number | null
          result_id: string
          standard_key?: string
          standard_version_id?: string | null
          stroke: number
          time_ms: number
        }
        Update: {
          achieved_on?: string
          athlete_id?: string
          course?: string
          created_at?: string
          distance?: number
          id?: string
          improvement_ms?: number | null
          kind?: string
          meet_id?: string
          minimum_ms?: number | null
          owner_id?: string
          previous_ms?: number | null
          result_id?: string
          standard_key?: string
          standard_version_id?: string | null
          stroke?: number
          time_ms?: number
        }
        Relationships: [
          {
            foreignKeyName: "athlete_achievements_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "athlete_achievements_meet_id_fkey"
            columns: ["meet_id"]
            isOneToOne: false
            referencedRelation: "meets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "athlete_achievements_result_id_fkey"
            columns: ["result_id"]
            isOneToOne: false
            referencedRelation: "results"
            referencedColumns: ["id"]
          },
        ]
      }
      athletes: {
        Row: {
          active_status: boolean
          asociacion_name: string | null
          birth_date: string | null
          club_id: string | null
          club_name: string | null
          created_at: string
          estado_name: string | null
          federation_id: string | null
          first_name: string
          gender: string | null
          group_id: string | null
          id: string
          is_active: boolean
          is_federated: boolean
          is_unattached: boolean
          last_name: string
          middle_initial: string | null
          normalized_slug: string | null
          owner_id: string | null
          para_classification: string | null
          parental_consent_at: string | null
          parental_consent_confirmed: boolean
          preferred_name: string | null
          registration_expires_on: string | null
          team_id: string | null
          tm_athlete_id: string | null
        }
        ComputedFields: never
        Insert: {
          active_status?: boolean
          asociacion_name?: string | null
          birth_date?: string | null
          club_id?: string | null
          club_name?: string | null
          created_at?: string
          estado_name?: string | null
          federation_id?: string | null
          first_name: string
          gender?: string | null
          group_id?: string | null
          id?: string
          is_active?: boolean
          is_federated?: boolean
          is_unattached?: boolean
          last_name: string
          middle_initial?: string | null
          normalized_slug?: never
          owner_id?: string | null
          para_classification?: string | null
          parental_consent_at?: string | null
          parental_consent_confirmed?: boolean
          preferred_name?: string | null
          registration_expires_on?: string | null
          team_id?: string | null
          tm_athlete_id?: string | null
        }
        Update: {
          active_status?: boolean
          asociacion_name?: string | null
          birth_date?: string | null
          club_id?: string | null
          club_name?: string | null
          created_at?: string
          estado_name?: string | null
          federation_id?: string | null
          first_name?: string
          gender?: string | null
          group_id?: string | null
          id?: string
          is_active?: boolean
          is_federated?: boolean
          is_unattached?: boolean
          last_name?: string
          middle_initial?: string | null
          normalized_slug?: never
          owner_id?: string | null
          para_classification?: string | null
          parental_consent_at?: string | null
          parental_consent_confirmed?: boolean
          preferred_name?: string | null
          registration_expires_on?: string | null
          team_id?: string | null
          tm_athlete_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "athletes_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "athletes_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "athletes_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      club_brands: {
        Row: {
          club_id: string
          contact: string
          location: string
          motto: string
          official_name: string
          owner_id: string
          primary_color: string
          secondary_color: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          contact?: string
          location?: string
          motto?: string
          official_name?: string
          owner_id?: string
          primary_color?: string
          secondary_color?: string
          updated_at?: string
        }
        Update: {
          club_id?: string
          contact?: string
          location?: string
          motto?: string
          official_name?: string
          owner_id?: string
          primary_color?: string
          secondary_color?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_brands_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: true
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      club_documents: {
        Row: {
          club_id: string
          file_name: string
          id: string
          owner_id: string | null
          storage_path: string
          table_summary: NonNullable<Json>
          uploaded_at: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          file_name: string
          id?: string
          owner_id?: string | null
          storage_path: string
          table_summary?: NonNullable<Json>
          uploaded_at?: string
        }
        Update: {
          club_id?: string
          file_name?: string
          id?: string
          owner_id?: string | null
          storage_path?: string
          table_summary?: NonNullable<Json>
          uploaded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_documents_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      club_meets: {
        Row: {
          club_id: string
          id: string
          meet_id: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          id?: string
          meet_id: string
          owner_id?: string
        }
        Update: {
          club_id?: string
          id?: string
          meet_id?: string
          owner_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_meets_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_meets_meet_id_fkey"
            columns: ["meet_id"]
            isOneToOne: false
            referencedRelation: "meets"
            referencedColumns: ["id"]
          },
        ]
      }
      club_members: {
        Row: {
          active: boolean
          birth_date: string | null
          club_id: string
          document_id: string | null
          email: string | null
          first_name: string
          id: string
          last_name: string
          member_role: string
          notes: string
          owner_id: string | null
          phone: string | null
          source_key: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          birth_date?: string | null
          club_id: string
          document_id?: string | null
          email?: string | null
          first_name: string
          id?: string
          last_name?: string
          member_role?: string
          notes?: string
          owner_id?: string | null
          phone?: string | null
          source_key?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          birth_date?: string | null
          club_id?: string
          document_id?: string | null
          email?: string | null
          first_name?: string
          id?: string
          last_name?: string
          member_role?: string
          notes?: string
          owner_id?: string | null
          phone?: string | null
          source_key?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_members_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "club_members_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "club_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      clubs: {
        Row: {
          association: string | null
          contact_email: string | null
          contact_phone: string | null
          country_code: string
          created_at: string
          default_course: string
          division: string | null
          federation_code: string | null
          full_name: string | null
          head_coach: string | null
          id: string
          is_unattached: boolean
          logo_path: string | null
          logo_url: string | null
          name: string
          onboarding_completed: boolean
          owner_id: string | null
          region: string | null
          region_lsc: string | null
          short_name: string | null
          status: string
          team_code: string | null
          team_color: string | null
          team_type: string
        }
        ComputedFields: never
        Insert: {
          association?: string | null
          contact_email?: string | null
          contact_phone?: string | null
          country_code?: string
          created_at?: string
          default_course?: string
          division?: string | null
          federation_code?: string | null
          full_name?: string | null
          head_coach?: string | null
          id?: string
          is_unattached?: boolean
          logo_path?: string | null
          logo_url?: string | null
          name: string
          onboarding_completed?: boolean
          owner_id?: string | null
          region?: string | null
          region_lsc?: string | null
          short_name?: string | null
          status?: string
          team_code?: string | null
          team_color?: string | null
          team_type?: string
        }
        Update: {
          association?: string | null
          contact_email?: string | null
          contact_phone?: string | null
          country_code?: string
          created_at?: string
          default_course?: string
          division?: string | null
          federation_code?: string | null
          full_name?: string | null
          head_coach?: string | null
          id?: string
          is_unattached?: boolean
          logo_path?: string | null
          logo_url?: string | null
          name?: string
          onboarding_completed?: boolean
          owner_id?: string | null
          region?: string | null
          region_lsc?: string | null
          short_name?: string | null
          status?: string
          team_code?: string | null
          team_color?: string | null
          team_type?: string
        }
        Relationships: []
      }
      contact_submissions: {
        Row: {
          campaign: NonNullable<Json>
          club: string
          country: string
          created_at: string
          email: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          campaign?: NonNullable<Json>
          club: string
          country: string
          created_at?: string
          email: string
          id?: string
          name: string
        }
        Update: {
          campaign?: NonNullable<Json>
          club?: string
          country?: string
          created_at?: string
          email?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      entity_mappings: {
        Row: {
          asociacion_name: string | null
          club_id: string | null
          club_name: string | null
          created_at: string
          entity_name: string
          entity_type: string
          estado_name: string | null
          hytek_code: string
          id: string
          is_global: boolean
          owner_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asociacion_name?: string | null
          club_id?: string | null
          club_name?: string | null
          created_at?: string
          entity_name: string
          entity_type: string
          estado_name?: string | null
          hytek_code: string
          id?: string
          is_global?: boolean
          owner_id?: string | null
          updated_at?: string
        }
        Update: {
          asociacion_name?: string | null
          club_id?: string | null
          club_name?: string | null
          created_at?: string
          entity_name?: string
          entity_type?: string
          estado_name?: string | null
          hytek_code?: string
          id?: string
          is_global?: boolean
          owner_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "entity_mappings_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      entry_assistant_drafts: {
        Row: {
          club_id: string | null
          id: string
          meet_id: string
          owner_id: string
          rows: NonNullable<Json>
          rules: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          club_id?: string | null
          id?: string
          meet_id: string
          owner_id?: string
          rows?: NonNullable<Json>
          rules?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          club_id?: string | null
          id?: string
          meet_id?: string
          owner_id?: string
          rows?: NonNullable<Json>
          rules?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "entry_assistant_drafts_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_assistant_drafts_meet_id_fkey"
            columns: ["meet_id"]
            isOneToOne: false
            referencedRelation: "meets"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          club_id: string
          course: string | null
          distance: number
          event_fee: number | null
          event_number: string | null
          gender: string | null
          id: string
          is_relay: boolean
          max_age: number | null
          meet_id: string
          min_age: number | null
          owner_id: string | null
          qualifying_times_ms: Json | null
          round_type: string
          session_number: number
          setup_metadata: Json | null
          stroke: number
        }
        ComputedFields: never
        Insert: {
          club_id?: string
          course?: string | null
          distance: number
          event_fee?: number | null
          event_number?: string | null
          gender?: string | null
          id?: string
          is_relay?: boolean
          max_age?: number | null
          meet_id: string
          min_age?: number | null
          owner_id?: string | null
          qualifying_times_ms?: Json | null
          round_type?: string
          session_number?: number
          setup_metadata?: Json | null
          stroke: number
        }
        Update: {
          club_id?: string
          course?: string | null
          distance?: number
          event_fee?: number | null
          event_number?: string | null
          gender?: string | null
          id?: string
          is_relay?: boolean
          max_age?: number | null
          meet_id?: string
          min_age?: number | null
          owner_id?: string | null
          qualifying_times_ms?: Json | null
          round_type?: string
          session_number?: number
          setup_metadata?: Json | null
          stroke?: number
        }
        Relationships: [
          {
            foreignKeyName: "events_meet_id_fkey"
            columns: ["meet_id"]
            isOneToOne: false
            referencedRelation: "meets"
            referencedColumns: ["id"]
          },
        ]
      }
      groups: {
        Row: {
          code: string
          id: string
          name: string
          owner_id: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: string
          name: string
          owner_id?: string | null
        }
        Update: {
          code?: string
          id?: string
          name?: string
          owner_id?: string | null
        }
        Relationships: []
      }
      import_logs: {
        Row: {
          created_at: string
          file_name: string
          file_type: string
          id: string
          owner_id: string | null
          summary: Json | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          file_name: string
          file_type: string
          id?: string
          owner_id?: string | null
          summary?: Json | null
        }
        Update: {
          created_at?: string
          file_name?: string
          file_type?: string
          id?: string
          owner_id?: string | null
          summary?: Json | null
        }
        Relationships: []
      }
      legal_acceptances: {
        Row: {
          accepted_at: string
          club_id: string | null
          document_type: string
          document_version: string
          id: string
          user_agent: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          club_id?: string | null
          document_type: string
          document_version: string
          id?: string
          user_agent?: string
          user_id: string
        }
        Update: never
        Relationships: []
      }
      meet_entries: {
        Row: {
          athlete_id: string
          club_id: string
          created_at: string
          entry_origin: string
          event_id: string
          heat: number | null
          id: string
          is_exhibition: boolean
          lane: number | null
          meet_id: string
          owner_id: string
          reference_date: string | null
          representation_code: string | null
          representation_name: string | null
          representation_type: string
          seed_course: string | null
          seed_time_ms: number | null
          seeding_time_ms: number | null
          status: string
          time_converted: boolean
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          club_id?: string
          created_at?: string
          entry_origin?: string
          event_id: string
          heat?: number | null
          id?: string
          is_exhibition?: boolean
          lane?: number | null
          meet_id: string
          owner_id?: string
          reference_date?: string | null
          representation_code?: string | null
          representation_name?: string | null
          representation_type?: string
          seed_course?: string | null
          seed_time_ms?: number | null
          seeding_time_ms?: number | null
          status?: string
          time_converted?: boolean
        }
        Update: {
          athlete_id?: string
          club_id?: string
          created_at?: string
          entry_origin?: string
          event_id?: string
          heat?: number | null
          id?: string
          is_exhibition?: boolean
          lane?: number | null
          meet_id?: string
          owner_id?: string
          reference_date?: string | null
          representation_code?: string | null
          representation_name?: string | null
          representation_type?: string
          seed_course?: string | null
          seed_time_ms?: number | null
          seeding_time_ms?: number | null
          status?: string
          time_converted?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "meet_entries_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meet_entries_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meet_entries_meet_id_fkey"
            columns: ["meet_id"]
            isOneToOne: false
            referencedRelation: "meets"
            referencedColumns: ["id"]
          },
        ]
      }
      meet_seeding_sessions: {
        Row: {
          closed: boolean
          conversion_enabled: boolean
          conversion_factor: number
          id: string
          lanes: number
          meet_id: string
          mode: string
          owner_id: string
          revision: number
          session_number: number
        }
        ComputedFields: never
        Insert: {
          closed?: boolean
          conversion_enabled?: boolean
          conversion_factor?: number
          id?: string
          lanes?: number
          meet_id: string
          mode?: string
          owner_id?: string
          revision?: number
          session_number: number
        }
        Update: {
          closed?: boolean
          conversion_enabled?: boolean
          conversion_factor?: number
          id?: string
          lanes?: number
          meet_id?: string
          mode?: string
          owner_id?: string
          revision?: number
          session_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "meet_seeding_sessions_meet_id_fkey"
            columns: ["meet_id"]
            isOneToOne: false
            referencedRelation: "meets"
            referencedColumns: ["id"]
          },
        ]
      }
      meets: {
        Row: {
          age_up_date: string | null
          altitude: number | null
          athlete_surcharge: number
          city: string | null
          club_id: string
          course: string
          created_at: string
          end_date: string | null
          facility_name: string | null
          file_hash: string | null
          id: string
          ind_entry_fee: number
          lanes_count: number | null
          location: string | null
          max_ind_entries: number | null
          max_ind_per_session: number | null
          max_relay_entries: number | null
          max_total_entries: number | null
          name: string
          owner_id: string | null
          relay_entry_fee: number
          scoring_system: NonNullable<Json>
          source_format: string | null
          start_date: string | null
        }
        ComputedFields: never
        Insert: {
          age_up_date?: string | null
          altitude?: number | null
          athlete_surcharge?: number
          city?: string | null
          club_id?: string
          course?: string
          created_at?: string
          end_date?: string | null
          facility_name?: string | null
          file_hash?: string | null
          id?: string
          ind_entry_fee?: number
          lanes_count?: number | null
          location?: string | null
          max_ind_entries?: number | null
          max_ind_per_session?: number | null
          max_relay_entries?: number | null
          max_total_entries?: number | null
          name: string
          owner_id?: string | null
          relay_entry_fee?: number
          scoring_system?: NonNullable<Json>
          source_format?: string | null
          start_date?: string | null
        }
        Update: {
          age_up_date?: string | null
          altitude?: number | null
          athlete_surcharge?: number
          city?: string | null
          club_id?: string
          course?: string
          created_at?: string
          end_date?: string | null
          facility_name?: string | null
          file_hash?: string | null
          id?: string
          ind_entry_fee?: number
          lanes_count?: number | null
          location?: string | null
          max_ind_entries?: number | null
          max_ind_per_session?: number | null
          max_relay_entries?: number | null
          max_total_entries?: number | null
          name?: string
          owner_id?: string | null
          relay_entry_fee?: number
          scoring_system?: NonNullable<Json>
          source_format?: string | null
          start_date?: string | null
        }
        Relationships: []
      }
      profile_settings: {
        Row: {
          accent_color: string
          active_club_id: string | null
          club_id: string | null
          display_name: string
          primary_color: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accent_color?: string
          active_club_id?: string | null
          club_id?: string | null
          display_name?: string
          primary_color?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          accent_color?: string
          active_club_id?: string | null
          club_id?: string | null
          display_name?: string
          primary_color?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          club_id: string
          created_at: string
          full_name: string
          id: string
          role: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          created_at?: string
          full_name?: string
          id: string
          role?: string
        }
        Update: {
          club_id?: string
          created_at?: string
          full_name?: string
          id?: string
          role?: string
        }
        Relationships: []
      }
      ranking_swims: {
        Row: {
          association: string | null
          birth_year: number | null
          course: string
          created_at: string
          distance: number
          first_name: string
          gender: string | null
          id: string
          last_name: string
          meet_date: string | null
          meet_key: string
          meet_name: string
          owner_id: string
          round: string
          season_year: number
          stroke: number
          swimmer_key: string
          team_code: string | null
          team_name: string | null
          time_ms: number
        }
        ComputedFields: never
        Insert: {
          association?: string | null
          birth_year?: number | null
          course: string
          created_at?: string
          distance: number
          first_name: string
          gender?: string | null
          id?: string
          last_name: string
          meet_date?: string | null
          meet_key: string
          meet_name: string
          owner_id?: string
          round?: string
          season_year: number
          stroke: number
          swimmer_key: string
          team_code?: string | null
          team_name?: string | null
          time_ms: number
        }
        Update: {
          association?: string | null
          birth_year?: number | null
          course?: string
          created_at?: string
          distance?: number
          first_name?: string
          gender?: string | null
          id?: string
          last_name?: string
          meet_date?: string | null
          meet_key?: string
          meet_name?: string
          owner_id?: string
          round?: string
          season_year?: number
          stroke?: number
          swimmer_key?: string
          team_code?: string | null
          team_name?: string | null
          time_ms?: number
        }
        Relationships: []
      }
      record_transfers: {
        Row: {
          copied: number
          created_at: string
          id: string
          owner_id: string
          skipped: number
          target_athlete_id: string
          undone_at: string | null
        }
        ComputedFields: never
        Insert: {
          copied?: number
          created_at?: string
          id?: string
          owner_id?: string
          skipped?: number
          target_athlete_id: string
          undone_at?: string | null
        }
        Update: {
          copied?: number
          created_at?: string
          id?: string
          owner_id?: string
          skipped?: number
          target_athlete_id?: string
          undone_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "record_transfers_target_athlete_id_fkey"
            columns: ["target_athlete_id"]
            isOneToOne: false
            referencedRelation: "athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      relay_entries: {
        Row: {
          alt_1_id: string | null
          alt_2_id: string | null
          club_id: string
          created_at: string
          dq_code: string | null
          event_id: string
          finals_time_ms: number | null
          heat: number | null
          id: string
          is_exhibition: boolean
          lane: number | null
          meet_id: string
          owner_id: string
          place: number | null
          points_scored: number | null
          relay_letter: string
          run_splits: NonNullable<Json>
          seed_course: string | null
          seed_time_ms: number | null
          seeding_time_ms: number | null
          status: string
          swimmer_1_id: string
          swimmer_2_id: string
          swimmer_3_id: string
          swimmer_4_id: string
        }
        ComputedFields: never
        Insert: {
          alt_1_id?: string | null
          alt_2_id?: string | null
          club_id: string
          created_at?: string
          dq_code?: string | null
          event_id: string
          finals_time_ms?: number | null
          heat?: number | null
          id?: string
          is_exhibition?: boolean
          lane?: number | null
          meet_id: string
          owner_id?: string
          place?: number | null
          points_scored?: number | null
          relay_letter: string
          run_splits?: NonNullable<Json>
          seed_course?: string | null
          seed_time_ms?: number | null
          seeding_time_ms?: number | null
          status?: string
          swimmer_1_id: string
          swimmer_2_id: string
          swimmer_3_id: string
          swimmer_4_id: string
        }
        Update: {
          alt_1_id?: string | null
          alt_2_id?: string | null
          club_id?: string
          created_at?: string
          dq_code?: string | null
          event_id?: string
          finals_time_ms?: number | null
          heat?: number | null
          id?: string
          is_exhibition?: boolean
          lane?: number | null
          meet_id?: string
          owner_id?: string
          place?: number | null
          points_scored?: number | null
          relay_letter?: string
          run_splits?: NonNullable<Json>
          seed_course?: string | null
          seed_time_ms?: number | null
          seeding_time_ms?: number | null
          status?: string
          swimmer_1_id?: string
          swimmer_2_id?: string
          swimmer_3_id?: string
          swimmer_4_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "relay_entries_alt_1_id_fkey"
            columns: ["alt_1_id"]
            isOneToOne: false
            referencedRelation: "athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relay_entries_alt_2_id_fkey"
            columns: ["alt_2_id"]
            isOneToOne: false
            referencedRelation: "athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relay_entries_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relay_entries_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relay_entries_meet_id_fkey"
            columns: ["meet_id"]
            isOneToOne: false
            referencedRelation: "meets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relay_entries_swimmer_1_id_fkey"
            columns: ["swimmer_1_id"]
            isOneToOne: false
            referencedRelation: "athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relay_entries_swimmer_2_id_fkey"
            columns: ["swimmer_2_id"]
            isOneToOne: false
            referencedRelation: "athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relay_entries_swimmer_3_id_fkey"
            columns: ["swimmer_3_id"]
            isOneToOne: false
            referencedRelation: "athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relay_entries_swimmer_4_id_fkey"
            columns: ["swimmer_4_id"]
            isOneToOne: false
            referencedRelation: "athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      results: {
        Row: {
          aqua_points: number | null
          athlete_id: string
          club_id: string
          course: string | null
          created_at: string
          dq_code: string | null
          dq_description: string | null
          event_id: string | null
          final_time_ms: number | null
          heat: number | null
          id: string
          is_dq: boolean
          is_exhibition: boolean
          lane: number | null
          meet_id: string
          origin_team: string | null
          owner_id: string | null
          place: number | null
          points_scored: number | null
          representation_code: string | null
          representation_name: string | null
          representation_type: string
          round: string | null
          run_entry_id: string | null
          scoring_category: string | null
          scoring_club_id: string | null
          scoring_unattached: boolean
          seed_time_ms: number | null
          source_result_id: string | null
          status: string
          stroke_rate: number | null
          transfer_id: string | null
          video_url: string | null
        }
        ComputedFields: never
        Insert: {
          aqua_points?: number | null
          athlete_id: string
          club_id?: string
          course?: string | null
          created_at?: string
          dq_code?: string | null
          dq_description?: string | null
          event_id?: string | null
          final_time_ms?: number | null
          heat?: number | null
          id?: string
          is_dq?: boolean
          is_exhibition?: boolean
          lane?: number | null
          meet_id: string
          origin_team?: string | null
          owner_id?: string | null
          place?: number | null
          points_scored?: number | null
          representation_code?: string | null
          representation_name?: string | null
          representation_type?: string
          round?: string | null
          run_entry_id?: string | null
          scoring_category?: string | null
          scoring_club_id?: string | null
          scoring_unattached?: boolean
          seed_time_ms?: number | null
          source_result_id?: string | null
          status?: string
          stroke_rate?: number | null
          transfer_id?: string | null
          video_url?: string | null
        }
        Update: {
          aqua_points?: number | null
          athlete_id?: string
          club_id?: string
          course?: string | null
          created_at?: string
          dq_code?: string | null
          dq_description?: string | null
          event_id?: string | null
          final_time_ms?: number | null
          heat?: number | null
          id?: string
          is_dq?: boolean
          is_exhibition?: boolean
          lane?: number | null
          meet_id?: string
          origin_team?: string | null
          owner_id?: string | null
          place?: number | null
          points_scored?: number | null
          representation_code?: string | null
          representation_name?: string | null
          representation_type?: string
          round?: string | null
          run_entry_id?: string | null
          scoring_category?: string | null
          scoring_club_id?: string | null
          scoring_unattached?: boolean
          seed_time_ms?: number | null
          source_result_id?: string | null
          status?: string
          stroke_rate?: number | null
          transfer_id?: string | null
          video_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "results_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "results_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "results_meet_id_fkey"
            columns: ["meet_id"]
            isOneToOne: false
            referencedRelation: "meets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "results_run_entry_id_fkey"
            columns: ["run_entry_id"]
            isOneToOne: false
            referencedRelation: "meet_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "results_scoring_club_id_fkey"
            columns: ["scoring_club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "results_source_result_id_fkey"
            columns: ["source_result_id"]
            isOneToOne: false
            referencedRelation: "results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "results_transfer_id_fkey"
            columns: ["transfer_id"]
            isOneToOne: false
            referencedRelation: "record_transfers"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_reports: {
        Row: {
          brand: NonNullable<Json>
          club_id: string
          created_at: string
          expires_at: string | null
          id: string
          last_opened_at: string | null
          opens: number
          owner_id: string
          privacy: NonNullable<Json>
          revoked_at: string | null
          storage_path: string
          title: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          brand: NonNullable<Json>
          club_id: string
          created_at?: string
          expires_at?: string | null
          id?: string
          last_opened_at?: string | null
          opens?: number
          owner_id?: string
          privacy: NonNullable<Json>
          revoked_at?: string | null
          storage_path: string
          title: string
          token_hash: string
        }
        Update: {
          brand?: NonNullable<Json>
          club_id?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          last_opened_at?: string | null
          opens?: number
          owner_id?: string
          privacy?: NonNullable<Json>
          revoked_at?: string | null
          storage_path?: string
          title?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_reports_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      splits: {
        Row: {
          cumulative_time_ms: number
          id: string
          lap_time_ms: number | null
          owner_id: string | null
          result_id: string
          split_distance: number
        }
        ComputedFields: never
        Insert: {
          cumulative_time_ms: number
          id?: string
          lap_time_ms?: number | null
          owner_id?: string | null
          result_id: string
          split_distance: number
        }
        Update: {
          cumulative_time_ms?: number
          id?: string
          lap_time_ms?: number | null
          owner_id?: string | null
          result_id?: string
          split_distance?: number
        }
        Relationships: [
          {
            foreignKeyName: "splits_result_id_fkey"
            columns: ["result_id"]
            isOneToOne: false
            referencedRelation: "results"
            referencedColumns: ["id"]
          },
        ]
      }
      standard_versions: {
        Row: {
          active: boolean
          document_name: string
          effective_from: string | null
          id: string
          imported_at: string | null
          owner_id: string
          season_year: number | null
          standards: NonNullable<Json>
          warnings: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          document_name: string
          effective_from?: string | null
          id?: string
          imported_at?: string | null
          owner_id?: string
          season_year?: number | null
          standards: NonNullable<Json>
          warnings?: NonNullable<Json>
        }
        Update: {
          active?: boolean
          document_name?: string
          effective_from?: string | null
          id?: string
          imported_at?: string | null
          owner_id?: string
          season_year?: number | null
          standards?: NonNullable<Json>
          warnings?: NonNullable<Json>
        }
        Relationships: []
      }
      swim_categories: {
        Row: {
          age_max: number | null
          age_min: number | null
          created_at: string
          id: string
          name: string
          owner_id: string
          sort: number
        }
        ComputedFields: never
        Insert: {
          age_max?: number | null
          age_min?: number | null
          created_at?: string
          id?: string
          name: string
          owner_id?: string
          sort?: number
        }
        Update: {
          age_max?: number | null
          age_min?: number | null
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
          sort?: number
        }
        Relationships: []
      }
      teams: {
        Row: {
          club_id: string
          code: string
          created_at: string
          id: string
          lsc: string | null
          name: string
          owner_id: string | null
        }
        ComputedFields: never
        Insert: {
          club_id?: string
          code: string
          created_at?: string
          id?: string
          lsc?: string | null
          name: string
          owner_id?: string | null
        }
        Update: {
          club_id?: string
          code?: string
          created_at?: string
          id?: string
          lsc?: string | null
          name?: string
          owner_id?: string | null
        }
        Relationships: []
      }
      time_standards: {
        Row: {
          age_group: string | null
          age_max: number | null
          age_min: number | null
          course: string
          distance: number
          gender: string | null
          id: string
          name: string
          owner_id: string | null
          qualifying_time_ms: number
          season_year: number | null
          stroke: number
        }
        ComputedFields: never
        Insert: {
          age_group?: string | null
          age_max?: number | null
          age_min?: number | null
          course: string
          distance: number
          gender?: string | null
          id?: string
          name: string
          owner_id?: string | null
          qualifying_time_ms: number
          season_year?: number | null
          stroke: number
        }
        Update: {
          age_group?: string | null
          age_max?: number | null
          age_min?: number | null
          course?: string
          distance?: number
          gender?: string | null
          id?: string
          name?: string
          owner_id?: string | null
          qualifying_time_ms?: number
          season_year?: number | null
          stroke?: number
        }
        Relationships: []
      }
      training_attendance: {
        Row: {
          athlete_id: string
          id: string
          notes: string
          owner_id: string
          session: string
          status: string
          training_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          id?: string
          notes?: string
          owner_id?: string
          session: string
          status: string
          training_date: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          id?: string
          notes?: string
          owner_id?: string
          session?: string
          status?: string
          training_date?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_attendance_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      activate_standard_version: { Args: { p_id: string }; Returns: undefined }
      commit_entry_assistant: { Args: { p_draft: string }; Returns: number }
      complete_club_onboarding: {
        Args: {
          p_association?: string
          p_default_course?: string
          p_federation_code?: string
          p_logo_path?: string | null
          p_logo_url?: string | null
          p_name: string
        }
        Returns: Json
      }
      forget_athlete_permanently: {
        Args: { p_athlete_id: string }
        Returns: Json
      }
      get_my_tenant_context: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_user_club_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_user_role: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      is_club_active: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      super_admin_set_club_status: {
        Args: { p_club_id: string; p_status: string }
        Returns: undefined
      }
      super_admin_set_profile_role: {
        Args: { p_club_id?: string | null; p_role: string; p_user_id: string }
        Returns: undefined
      }
      super_admin_switch_club: {
        Args: { p_club_id: string }
        Returns: Json
      }
      compute_athlete_achievements: {
        Args: { p_owner: string }
        Returns: {
          achieved_on: string
          athlete_id: string
          course: string
          distance: number
          improvement_ms: number
          kind: string
          meet_id: string
          minimum_ms: number
          owner_id: string
          previous_ms: number
          result_id: string
          standard_key: string
          standard_version_id: string
          stroke: number
          time_ms: number
        }[]
      }
      configure_run_points: {
        Args: { p_individual: Json; p_meet: string; p_relay: Json }
        Returns: undefined
      }
      copy_athlete_history: {
        Args: { _results: string[]; _target: string }
        Returns: Json
      }
      decide_app_access: {
        Args: { p_approve: boolean; p_id: string }
        Returns: undefined
      }
      find_athlete_record_sources: {
        Args: { _name?: string; _target: string }
        Returns: {
          birth_date: string
          federation_id: string
          first_name: string
          gender: string
          id: string
          last_name: string
          match: string
          results: number
          team: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      import_club_members: {
        Args: { p_club_id: string; p_document_id: string; p_members: Json }
        Returns: number
      }
      import_meet_payload: { Args: { p_payload: Json }; Returns: Json }
      import_meet_setup: {
        Args: { p_file_name: string; p_setup: Json }
        Returns: string
      }
      import_standard_version: {
        Args: {
          p_document: string
          p_effective?: string
          p_standards?: Json
          p_warnings?: Json
          p_year?: number
        }
        Returns: string
      }
      is_app_owner: { Args: Record<PropertyKey, never>; Returns: boolean }
      merge_clubs: {
        Args: { p_source: string; p_target: string }
        Returns: Json
      }
      open_shared_report: {
        Args: { p_count?: boolean; p_hash: string }
        Returns: {
          brand: Json
          expires_at: string
          id: string
          owner_id: string
          storage_path: string
          title: string
        }[]
      }
      ranking_board: {
        Args: {
          p_age_max?: number
          p_age_min?: number
          p_association?: string
          p_course: string
          p_distance: number
          p_gender?: string
          p_limit?: number
          p_meet_key?: string
          p_season: number
          p_stroke: number
        }
        Returns: {
          age: number
          association: string
          first_name: string
          gender: string
          last_name: string
          meet_date: string
          meet_name: string
          place: number
          swimmer_key: string
          swims: number
          team_code: string
          team_name: string
          time_ms: number
        }[]
      }
      ranking_options: { Args: Record<PropertyKey, never>; Returns: Json }
      recalculate_run_event: {
        Args: { p_event: string; p_round: string }
        Returns: undefined
      }
      reopen_meet_seeding: {
        Args: { p_meet: string; p_revision: number; p_session: number }
        Returns: undefined
      }
      request_app_access: { Args: Record<PropertyKey, never>; Returns: Json }
      reset_management_data: {
        Args: { p_confirmation: string }
        Returns: undefined
      }
      resolve_import_event: {
        Args: {
          p_distance: number
          p_gender: string
          p_max_age: number
          p_meet_id: string
          p_min_age: number
          p_number: string
          p_stroke: number
        }
        Returns: string
      }
      resolve_import_identity: {
        Args: { p_data: Json; p_kind: string }
        Returns: string
      }
      resolve_import_meet: {
        Args: {
          p_course: string
          p_end_date: string
          p_location: string
          p_name: string
          p_start_date: string
        }
        Returns: string
      }
      save_meet_seeding: {
        Args: {
          p_close?: boolean
          p_conversion: boolean
          p_factor: number
          p_lanes: number
          p_meet: string
          p_mode: string
          p_revision: number
          p_rows: Json
          p_session: number
        }
        Returns: number
      }
      save_run_heat: {
        Args: {
          p_event: string
          p_heat: number
          p_meet: string
          p_round: string
          p_rows: Json
        }
        Returns: number
      }
      save_training_attendance: {
        Args: { p_date: string; p_rows: Json; p_session: string }
        Returns: number
      }
      get_my_access_status: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      manage_account_access: {
        Args: {
          p_action: string
          p_expires_at?: string | null
          p_id: string
          p_notes?: string | null
          p_plan_name?: string | null
          p_reason?: string | null
        }
        Returns: Json
      }
      owner_account_data_snapshot: {
        Args: { p_user_id: string }
        Returns: Json
      }
      owner_list_managed_accounts: {
        Args: Record<PropertyKey, never>
        Returns: {
          athletes_count: number
          club_code: string
          club_name: string
          clubs_count: number
          created_at: string
          decided_at: string | null
          display_name: string
          documents_count: number
          email: string
          has_admin_role: boolean
          id: string
          is_owner: boolean
          meets_count: number
          owner_notes: string | null
          plan_name: string
          reactivated_at: string | null
          results_count: number
          status: string
          subscription_expires_at: string | null
          suspended_at: string | null
          suspension_reason: string | null
          user_id: string
        }[]
      }
      owner_sync_profiles_to_access_requests: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      set_app_access_suspended: {
        Args: { p_id: string; p_suspend: boolean }
        Returns: undefined
      }
      suspend_expired_accounts: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      swim_name_key: { Args: { _t: string }; Returns: string }
      swimmer_slug: {
        Args: { p_birth: string; p_first: string; p_last: string }
        Returns: string
      }
      transfer_athlete_club: {
        Args: { p_athlete: string; p_club: string; p_expected_club?: string }
        Returns: Json
      }
      transfer_athlete_records: {
        Args: { _club?: string; _name?: string; _target: string }
        Returns: Json
      }
      transfer_selected_athlete_records: {
        Args: { _sources: string[]; _target: string }
        Returns: Json
      }
      undo_athlete_history: { Args: { _transfer: string }; Returns: number }
    }
    Enums: {
      app_role: "admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin"],
    },
  },
} as const
