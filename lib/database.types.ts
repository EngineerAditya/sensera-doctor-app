/**
 * lib/database.types.ts
 *
 * Hand-written Database type mirroring the SHARED public schema in Supabase
 * (the patient app and the doctor app point at the same project). Keep these
 * shapes in lockstep with supabase/migrations/*.sql in BOTH repos — mismatches
 * surface as `never`-typed query results.
 *
 * Patient-side tables (profiles, documents, medications, vitals, …) are mirrored
 * here so the doctor app is fully typed when it reads a consented patient's PHR
 * (Phase 1). Doctor-side tables (doctor_profiles, doctor_clinics) are the new
 * objects added by migration 0014 in this repo.
 */

import type { BloodGroup, Gender } from './enums';
import type { DocumentLabel } from './constants';

export type { BloodGroup, Gender };

// Mirrored from the patient app (originally in lib/meds.ts there). Inlined here
// so the doctor app doesn't carry the patient medication-scheduling module.
export type MedicationForm =
  | 'tablet'
  | 'capsule'
  | 'syrup'
  | 'injection'
  | 'drops'
  | 'other';
export type ScheduleType = 'fixed' | 'interval' | 'prn';

export type OcrStatus = 'pending' | 'processing' | 'done' | 'failed' | 'skipped';
export type VitalKind =
  | 'blood_sugar'
  | 'blood_pressure'
  | 'weight'
  | 'heart_rate'
  | 'spo2'
  | 'temperature'
  | 'height'
  | 'custom';
export type VitalContext = 'fasting' | 'post_prandial' | 'random' | 'other';
export type FamilyLinkStatus = 'pending' | 'accepted' | 'revoked';

// ─── Doctor-side (migration 0014) ───────────────────────────────────────────
export type DoctorVerificationStatus =
  | 'pending'
  | 'verified'
  | 'rejected'
  | 'suspended';
export type ConsultSessionStatus =
  | 'pending'
  | 'active'
  | 'revoked'
  | 'expired'
  | 'completed';

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      // ─── Doctor-side tables (0014) ──────────────────────────────────────
      doctor_profiles: {
        Row: {
          id: string;
          full_name: string;
          specialty: string | null;
          registration_number: string | null;
          council: string | null;
          mobile: string | null;
          verification_status: DoctorVerificationStatus;
          verified_at: string | null;
          // 0016: stamped by submit_doctor_verification(); non-null + status
          // 'pending' == "submitted, under review".
          verification_submitted_at: string | null;
          verification_rejection_reason: string | null;
          // 0016: identity frozen at approve time by verify_doctor(); the source
          // of truth issue_prescription() stamps onto a prescription.
          verified_registration_number: string | null;
          verified_full_name: string | null;
          verified_council: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name: string;
          specialty?: string | null;
          registration_number?: string | null;
          council?: string | null;
          mobile?: string | null;
          verification_status?: DoctorVerificationStatus;
          verified_at?: string | null;
          verification_submitted_at?: string | null;
          verification_rejection_reason?: string | null;
          verified_registration_number?: string | null;
          verified_full_name?: string | null;
          verified_council?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          // verification_* columns are intentionally NOT updatable by the client —
          // a trigger pins them; only submit_doctor_verification() / verify_doctor()
          // (service role) flip them.
          full_name?: string;
          specialty?: string | null;
          registration_number?: string | null;
          council?: string | null;
          mobile?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'doctor_profiles_id_fkey';
            columns: ['id'];
            isOneToOne: true;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };
      doctor_clinics: {
        Row: {
          id: string;
          doctor_id: string;
          name: string;
          address: string | null;
          phone: string | null;
          is_default: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          doctor_id: string;
          name: string;
          address?: string | null;
          phone?: string | null;
          is_default?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          address?: string | null;
          phone?: string | null;
          is_default?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'doctor_clinics_doctor_id_fkey';
            columns: ['doctor_id'];
            isOneToOne: false;
            referencedRelation: 'users';
            referencedColumns: ['id'];
          },
        ];
      };

      consult_sessions: {
        Row: {
          id: string;
          patient_id: string;
          doctor_id: string | null;
          clinic_id: string | null;
          status: ConsultSessionStatus;
          otp_hash: string | null;
          otp_expires_at: string | null;
          data_categories: string[];
          patient_name: string | null;
          patient_dob: string | null;
          patient_gender: Gender | null;
          valid_from: string | null;
          valid_until: string | null;
          created_at: string;
          redeemed_at: string | null;
          revoked_at: string | null;
          ended_at: string | null;
        };
        // Clients never write this table directly — all mutation is via RPCs
        // (create/redeem/revoke/extend). Insert/Update kept minimal for typing.
        Insert: {
          id?: string;
          patient_id: string;
          status?: ConsultSessionStatus;
        };
        Update: {
          status?: ConsultSessionStatus;
        };
        Relationships: [];
      };

      // ─── Prescriptions (0017) ───────────────────────────────────────────
      // Immutable / append-only. Clients SELECT only (patient OR issuing
      // doctor); the sole writer is issue_prescription(). No Update type —
      // a trigger blocks all updates.
      prescriptions: {
        Row: {
          id: string;
          consult_session_id: string | null;
          patient_id: string;
          doctor_id: string | null;
          clinic_id: string | null;
          doctor_name: string;
          doctor_registration_number: string | null;
          doctor_council: string | null;
          doctor_specialty: string | null;
          clinic_name: string | null;
          clinic_address: string | null;
          clinic_phone: string | null;
          patient_name: string | null;
          patient_dob: string | null;
          patient_gender: Gender | null;
          diagnosis: string | null;
          advice: string | null;
          follow_up_on: string | null;
          content_hash: string;
          issued_at: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      prescription_items: {
        Row: {
          id: string;
          prescription_id: string;
          position: number;
          name: string;
          dosage_amount: number | null;
          dosage_unit: string | null;
          form: MedicationForm;
          schedule_type: ScheduleType;
          times: string[];
          days_of_week: number[];
          interval_hours: number | null;
          window_start: string | null;
          window_end: string | null;
          duration_days: number | null;
          instructions: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };

      // ─── Patient-side tables (mirrored; read in Phase 1) ────────────────
      profiles: {
        Row: {
          id: string;
          name: string;
          mobile: string;
          blood_group: BloodGroup | null;
          gender: Gender | null;
          date_of_birth: string | null;
          allergies: string[];
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          timezone: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          name: string;
          mobile: string;
          blood_group?: BloodGroup | null;
          gender?: Gender | null;
          date_of_birth?: string | null;
          allergies?: string[];
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          timezone?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          mobile?: string;
          blood_group?: BloodGroup | null;
          gender?: Gender | null;
          date_of_birth?: string | null;
          allergies?: string[];
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          timezone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      documents: {
        Row: {
          id: string;
          user_id: string;
          drive_file_id: string;
          drive_web_url: string | null;
          file_name: string;
          label: DocumentLabel | null;
          mime_type: string;
          size_bytes: number | null;
          page_count: number | null;
          ocr_status: OcrStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          drive_file_id: string;
          drive_web_url?: string | null;
          file_name: string;
          label?: DocumentLabel | null;
          mime_type: string;
          size_bytes?: number | null;
          page_count?: number | null;
          ocr_status?: OcrStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          drive_web_url?: string | null;
          file_name?: string;
          label?: DocumentLabel | null;
          page_count?: number | null;
          ocr_status?: OcrStatus;
          updated_at?: string;
        };
        Relationships: [];
      };
      document_extractions: {
        Row: {
          id: string;
          document_id: string;
          raw_text: string | null;
          structured_data: Json | null;
          ocr_engine: string | null;
          confidence: number | null;
          error: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          document_id: string;
          raw_text?: string | null;
          structured_data?: Json | null;
          ocr_engine?: string | null;
          confidence?: number | null;
          error?: string | null;
          created_at?: string;
        };
        Update: {
          raw_text?: string | null;
          structured_data?: Json | null;
          ocr_engine?: string | null;
          confidence?: number | null;
          error?: string | null;
        };
        Relationships: [];
      };
      document_chunks: {
        Row: {
          id: string;
          document_id: string;
          extraction_id: string | null;
          page: number | null;
          chunk_index: number;
          content: string | null;
          embedding: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          document_id: string;
          extraction_id?: string | null;
          page?: number | null;
          chunk_index: number;
          content?: string | null;
          embedding?: string | null;
          created_at?: string;
        };
        Update: {
          page?: number | null;
          chunk_index?: number;
          content?: string | null;
          embedding?: string | null;
        };
        Relationships: [];
      };
      document_summaries: {
        Row: {
          id: string;
          document_id: string;
          summary: string;
          summary_type: string | null;
          model_used: string | null;
          prompt_used: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          document_id: string;
          summary: string;
          summary_type?: string | null;
          model_used?: string | null;
          prompt_used?: string | null;
          created_at?: string;
        };
        Update: {
          summary?: string;
          summary_type?: string | null;
          model_used?: string | null;
          prompt_used?: string | null;
        };
        Relationships: [];
      };
      medications: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          dosage_amount: number | null;
          dosage_unit: string | null;
          form: MedicationForm;
          schedule_type: ScheduleType;
          times: string[];
          days_of_week: number[];
          interval_hours: number | null;
          window_start: string | null;
          window_end: string | null;
          notes: string | null;
          reminders_enabled: boolean;
          reminder_lead_minutes: number;
          snooze_minutes: number;
          missed_nudge_minutes: number | null;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          dosage_amount?: number | null;
          dosage_unit?: string | null;
          form?: MedicationForm;
          schedule_type?: ScheduleType;
          times?: string[];
          days_of_week?: number[];
          interval_hours?: number | null;
          window_start?: string | null;
          window_end?: string | null;
          notes?: string | null;
          reminders_enabled?: boolean;
          reminder_lead_minutes?: number;
          snooze_minutes?: number;
          missed_nudge_minutes?: number | null;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          dosage_amount?: number | null;
          dosage_unit?: string | null;
          form?: MedicationForm;
          schedule_type?: ScheduleType;
          times?: string[];
          days_of_week?: number[];
          interval_hours?: number | null;
          window_start?: string | null;
          window_end?: string | null;
          notes?: string | null;
          reminders_enabled?: boolean;
          reminder_lead_minutes?: number;
          snooze_minutes?: number;
          missed_nudge_minutes?: number | null;
          active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      medication_doses: {
        Row: {
          id: string;
          user_id: string;
          medication_id: string;
          scheduled_date: string;
          slot: string | null;
          status: 'taken' | 'skipped';
          taken_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          medication_id: string;
          scheduled_date: string;
          slot?: string | null;
          status?: 'taken' | 'skipped';
          taken_at?: string;
          created_at?: string;
        };
        Update: {
          status?: 'taken' | 'skipped';
          taken_at?: string;
        };
        Relationships: [];
      };
      vitals: {
        Row: {
          id: string;
          user_id: string;
          kind: VitalKind;
          value1: number;
          value2: number | null;
          unit: string;
          measured_on: string;
          measured_at: string;
          notes: string | null;
          context: VitalContext | null;
          context_note: string | null;
          is_abnormal: boolean;
          custom_definition_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          kind: VitalKind;
          value1: number;
          value2?: number | null;
          unit: string;
          measured_on: string;
          measured_at?: string;
          notes?: string | null;
          context?: VitalContext | null;
          context_note?: string | null;
          is_abnormal?: boolean;
          custom_definition_id?: string | null;
          created_at?: string;
        };
        Update: {
          value1?: number;
          value2?: number | null;
          unit?: string;
          notes?: string | null;
          context?: VitalContext | null;
          context_note?: string | null;
          is_abnormal?: boolean;
        };
        Relationships: [];
      };
      custom_vitals_definitions: {
        Row: {
          id: string;
          patient_id: string;
          vital_name: string;
          unit_of_measurement: string;
          description: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          patient_id: string;
          vital_name: string;
          unit_of_measurement: string;
          description?: string | null;
          created_at?: string;
        };
        Update: {
          vital_name?: string;
          unit_of_measurement?: string;
          description?: string | null;
        };
        Relationships: [];
      };
      family_links: {
        Row: {
          id: string;
          owner_id: string;
          member_id: string | null;
          invited_email: string;
          status: FamilyLinkStatus;
          scope: string;
          created_at: string;
          accepted_at: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          member_id?: string | null;
          invited_email: string;
          status?: FamilyLinkStatus;
          scope?: string;
          created_at?: string;
          accepted_at?: string | null;
          updated_at?: string;
        };
        Update: {
          member_id?: string | null;
          status?: FamilyLinkStatus;
          scope?: string;
          accepted_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      delete_my_account: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      has_family_access: {
        Args: { p_owner: string; p_scope?: string };
        Returns: boolean;
      };
      get_shared_profile: {
        Args: { p_owner: string };
        Returns: {
          name: string;
          blood_group: BloodGroup | null;
          date_of_birth: string | null;
          timezone: string | null;
        }[];
      };
      match_document_chunks: {
        Args: { query_embedding: string; match_count?: number };
        Returns: {
          document_id: string;
          content: string | null;
          page: number | null;
          similarity: number;
        }[];
      };
      has_doctor_access: {
        Args: { p_patient: string; p_category?: string };
        Returns: boolean;
      };
      create_consult_session: {
        Args: { p_data_categories?: string[] };
        Returns: { session_id: string; otp: string; otp_expires_at: string }[];
      };
      redeem_consult_session: {
        Args: { p_otp: string; p_clinic_id: string | null };
        Returns: { session_id: string; patient_id: string; valid_until: string }[];
      };
      revoke_consult_session: {
        Args: { p_session_id: string };
        Returns: undefined;
      };
      extend_consult_session: {
        Args: { p_session_id: string; p_minutes?: number };
        Returns: string;
      };
      get_consult_profile: {
        Args: { p_patient: string };
        Returns: {
          name: string;
          gender: Gender | null;
          blood_group: BloodGroup | null;
          date_of_birth: string | null;
          allergies: string[];
        }[];
      };
      match_patient_chunks: {
        Args: { p_patient: string; query_embedding: string; match_count?: number };
        Returns: {
          document_id: string;
          content: string | null;
          page: number | null;
          similarity: number;
          doc_label: string | null;
          doc_created_at: string;
        }[];
      };
      submit_doctor_verification: {
        Args: { p_registration_number?: string | null; p_council?: string | null };
        Returns: undefined;
      };
      // service-role only; here for completeness.
      verify_doctor: {
        Args: { p_doctor_id: string; p_approve?: boolean; p_reason?: string | null };
        Returns: undefined;
      };
      issue_prescription: {
        Args: {
          p_session_id: string;
          p_items: Json;
          p_diagnosis?: string | null;
          p_advice?: string | null;
          p_follow_up_on?: string | null;
        };
        Returns: { prescription_id: string; issued_at: string }[];
      };
    };
    Enums: {
      blood_group_enum: BloodGroup;
      gender_enum: Gender;
      ocr_status_enum: OcrStatus;
      vital_kind_enum: VitalKind;
      family_link_status_enum: FamilyLinkStatus;
      doctor_verification_status_enum: DoctorVerificationStatus;
      consult_session_status_enum: ConsultSessionStatus;
    };
    CompositeTypes: Record<string, never>;
  };
};
