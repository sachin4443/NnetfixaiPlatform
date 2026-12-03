-- NETFIX AI: core schema (generated from lib/db/schema.ts and lib/db/finance.ts).
-- Idempotent: safe to run on an empty database or on one restored from Neon.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS netfix_finance;

CREATE TABLE IF NOT EXISTS "account" (
	"id" text PRIMARY KEY NOT NULL,
	"accountId" text NOT NULL,
	"providerId" text NOT NULL,
	"userId" text NOT NULL,
	"accessToken" text,
	"refreshToken" text,
	"idToken" text,
	"accessTokenExpiresAt" timestamp,
	"refreshTokenExpiresAt" timestamp,
	"scope" text,
	"password" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_account_company_mappings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"account_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"department" text DEFAULT '' NOT NULL,
	"access_policy" text DEFAULT 'owner_only' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"provider" text NOT NULL,
	"email_address" text NOT NULL,
	"display_name" text DEFAULT '' NOT NULL,
	"permission_mode" text DEFAULT 'owner_only' NOT NULL,
	"connection_status" text DEFAULT 'setup_required' NOT NULL,
	"sync_status" text DEFAULT 'not_connected' NOT NULL,
	"last_synced_at" timestamp with time zone,
	"organization_id" uuid,
	"auth_mode" text DEFAULT 'none' NOT NULL,
	"imap_host" text,
	"imap_port" integer,
	"imap_secure" boolean DEFAULT true NOT NULL,
	"smtp_host" text,
	"smtp_port" integer,
	"smtp_secure" boolean DEFAULT true NOT NULL,
	"username" text,
	"credential_ref" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"sync_frequency_minutes" integer DEFAULT 15 NOT NULL,
	"sync_folders" jsonb DEFAULT '["INBOX"]'::jsonb NOT NULL,
	"total_messages" integer DEFAULT 0 NOT NULL,
	"unread_messages" integer DEFAULT 0 NOT NULL,
	"pending_processing" integer DEFAULT 0 NOT NULL,
	"ai_processed" integer DEFAULT 0 NOT NULL,
	"security_alerts" integer DEFAULT 0 NOT NULL,
	"sync_error" text,
	"last_error_at" timestamp with time zone,
	"disconnected_at" timestamp with time zone,
	"is_default" boolean DEFAULT false NOT NULL,
	"last_tested_at" timestamp with time zone,
	"diagnostics" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_action_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"message_id" uuid,
	"thread_uuid" uuid,
	"company_id" uuid,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"assigned_to" text DEFAULT '' NOT NULL,
	"department" text DEFAULT '' NOT NULL,
	"due_at" timestamp with time zone,
	"priority" text DEFAULT 'P2' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"origin" text DEFAULT 'ai' NOT NULL,
	"dedupe_key" text NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"message_id" uuid NOT NULL,
	"account_id" uuid,
	"company_id" uuid,
	"filename" text NOT NULL,
	"mime_type" text DEFAULT 'application/octet-stream' NOT NULL,
	"size_bytes" bigint DEFAULT 0 NOT NULL,
	"sha256" text,
	"blob_pathname" text,
	"type_family" text DEFAULT 'other' NOT NULL,
	"document_type" text DEFAULT 'unknown' NOT NULL,
	"extracted_text" text DEFAULT '' NOT NULL,
	"ocr_status" text DEFAULT 'not_required' NOT NULL,
	"scan_status" text DEFAULT 'pending' NOT NULL,
	"risk_level" text DEFAULT 'unknown' NOT NULL,
	"risk_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_archive" boolean DEFAULT false NOT NULL,
	"is_password_protected" boolean DEFAULT false NOT NULL,
	"archive_contents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"processing_status" text DEFAULT 'received' NOT NULL,
	"indexed" boolean DEFAULT false NOT NULL,
	"page_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"actor_user_id" text DEFAULT '' NOT NULL,
	"actor_email" text DEFAULT '' NOT NULL,
	"action" text NOT NULL,
	"entity_type" text DEFAULT 'message' NOT NULL,
	"entity_id" text,
	"message_id" uuid,
	"account_id" uuid,
	"summary" text DEFAULT '' NOT NULL,
	"before_data" jsonb,
	"after_data" jsonb,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"email_address" text NOT NULL,
	"display_name" text DEFAULT '' NOT NULL,
	"domain" text DEFAULT '' NOT NULL,
	"contact_type" text DEFAULT 'unknown' NOT NULL,
	"company_id" uuid,
	"department" text DEFAULT '' NOT NULL,
	"is_internal" boolean DEFAULT false NOT NULL,
	"is_vip" boolean DEFAULT false NOT NULL,
	"is_blocked" boolean DEFAULT false NOT NULL,
	"is_allowed" boolean DEFAULT false NOT NULL,
	"message_count" integer DEFAULT 0 NOT NULL,
	"risk_flag" text DEFAULT 'none' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"first_contact_at" timestamp with time zone,
	"last_contact_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"message_id" uuid,
	"thread_uuid" uuid,
	"account_id" uuid,
	"company_id" uuid,
	"direction" text DEFAULT 'outbound' NOT NULL,
	"to_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cc_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"bcc_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"body_text" text DEFAULT '' NOT NULL,
	"body_html" text,
	"tone" text DEFAULT 'professional' NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"origin" text DEFAULT 'ai' NOT NULL,
	"model" text DEFAULT '' NOT NULL,
	"prompt_version" text DEFAULT 'v1' NOT NULL,
	"tokens_used" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"edited_by_human" boolean DEFAULT false NOT NULL,
	"sent_at" timestamp with time zone,
	"sent_by" text,
	"created_by" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_intelligence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"message_id" uuid NOT NULL,
	"account_id" uuid,
	"company_id" uuid,
	"primary_category" text DEFAULT 'Uncategorized' NOT NULL,
	"secondary_category" text DEFAULT '' NOT NULL,
	"category_confidence" real DEFAULT 0 NOT NULL,
	"classification_explanation" text DEFAULT '' NOT NULL,
	"supporting_text" text DEFAULT '' NOT NULL,
	"department" text DEFAULT '' NOT NULL,
	"topic" text DEFAULT '' NOT NULL,
	"business_entity" text DEFAULT '' NOT NULL,
	"financial_year" text DEFAULT '' NOT NULL,
	"region" text DEFAULT '' NOT NULL,
	"importance" text DEFAULT 'Normal' NOT NULL,
	"urgency" text DEFAULT 'Normal' NOT NULL,
	"confidentiality" text DEFAULT 'Internal' NOT NULL,
	"sentiment" text DEFAULT 'Neutral' NOT NULL,
	"intent" text DEFAULT 'Informational' NOT NULL,
	"action_required" boolean DEFAULT false NOT NULL,
	"summary_text" text DEFAULT '' NOT NULL,
	"summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"financial" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"legal" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"contracts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"compliance" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"extracted_entities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"detected_deadlines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"detected_actions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"risk_indicators" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"engine" text DEFAULT 'rules' NOT NULL,
	"model" text DEFAULT '' NOT NULL,
	"prompt_version" text DEFAULT 'v1' NOT NULL,
	"tokens_used" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"needs_review" boolean DEFAULT false NOT NULL,
	"human_corrected" boolean DEFAULT false NOT NULL,
	"corrected_category" text,
	"corrected_by" text,
	"corrected_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"job_type" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"account_id" uuid,
	"label" text DEFAULT '' NOT NULL,
	"source" text DEFAULT '' NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"total_items" integer DEFAULT 0 NOT NULL,
	"processed_items" integer DEFAULT 0 NOT NULL,
	"inserted" integer DEFAULT 0 NOT NULL,
	"updated" integer DEFAULT 0 NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"duplicates" integer DEFAULT 0 NOT NULL,
	"failed_items" integer DEFAULT 0 NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"cursor" text,
	"resumable" boolean DEFAULT true NOT NULL,
	"blob_pathname" text,
	"checksum" text,
	"size_bytes" bigint DEFAULT 0 NOT NULL,
	"record_count" integer DEFAULT 0 NOT NULL,
	"encryption" text DEFAULT 'aes-256-gcm' NOT NULL,
	"verified_at" timestamp with time zone,
	"retention_expires_at" timestamp with time zone,
	"error_summary" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"result" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" text DEFAULT '' NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_knowledge_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"message_id" uuid NOT NULL,
	"thread_uuid" uuid,
	"account_id" uuid,
	"company_id" uuid,
	"chunk_index" integer NOT NULL,
	"section_label" text DEFAULT 'body' NOT NULL,
	"chunk_text" text NOT NULL,
	"embedding" vector(1536),
	"category" text DEFAULT 'Uncategorized' NOT NULL,
	"department" text DEFAULT '' NOT NULL,
	"confidentiality" text DEFAULT 'Internal' NOT NULL,
	"security_status" text DEFAULT 'not_scanned' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"account_id" uuid NOT NULL,
	"company_id" uuid,
	"provider_message_id" text,
	"thread_id" text,
	"direction" text DEFAULT 'inbound' NOT NULL,
	"sender" text NOT NULL,
	"recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"preview" text DEFAULT '' NOT NULL,
	"body_text" text DEFAULT '' NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"is_starred" boolean DEFAULT false NOT NULL,
	"category" text DEFAULT 'Unclassified' NOT NULL,
	"priority" text DEFAULT 'Normal' NOT NULL,
	"security_status" text DEFAULT 'not_scanned' NOT NULL,
	"sender_name" text DEFAULT '' NOT NULL,
	"sender_domain" text DEFAULT '' NOT NULL,
	"message_id_header" text,
	"in_reply_to" text,
	"references_header" text,
	"headers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"size_bytes" integer DEFAULT 0 NOT NULL,
	"has_attachments" boolean DEFAULT false NOT NULL,
	"attachment_count" integer DEFAULT 0 NOT NULL,
	"folder" text DEFAULT 'inbox' NOT NULL,
	"labels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"content_fingerprint" text,
	"source" text DEFAULT 'sync' NOT NULL,
	"department" text DEFAULT '' NOT NULL,
	"secondary_category" text DEFAULT '' NOT NULL,
	"is_spam" boolean DEFAULT false NOT NULL,
	"is_deleted" boolean DEFAULT false NOT NULL,
	"deleted_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"thread_uuid" uuid,
	"ai_status" text DEFAULT 'pending' NOT NULL,
	"ai_processed_at" timestamp with time zone,
	"security_risk_score" integer DEFAULT 0 NOT NULL,
	"needs_review" boolean DEFAULT false NOT NULL,
	"raw_eml" text,
	"legal_hold" boolean DEFAULT false NOT NULL,
	"retention_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_n8n_config" (
	"owner_user_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"base_url" text DEFAULT '' NOT NULL,
	"webhook_path" text DEFAULT '' NOT NULL,
	"signing_secret_ref" text,
	"events" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_delivery_at" timestamp with time zone,
	"last_delivery_status" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"recipient_user_id" text NOT NULL,
	"message_id" uuid,
	"alert_id" uuid,
	"priority" text DEFAULT 'P2' NOT NULL,
	"type" text DEFAULT 'email' NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"role_target" text DEFAULT '' NOT NULL,
	"channels" jsonb DEFAULT '["in_app"]'::jsonb NOT NULL,
	"delivery_status" text DEFAULT 'pending' NOT NULL,
	"dedupe_key" text NOT NULL,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"delivered_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"acknowledged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"rule_type" text DEFAULT 'routing' NOT NULL,
	"scope" text DEFAULT 'user' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"priority_order" integer DEFAULT 100 NOT NULL,
	"match_field" text DEFAULT 'body' NOT NULL,
	"match_operator" text DEFAULT 'contains_any' NOT NULL,
	"match_values" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"conditions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"actions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"target_department" text DEFAULT '' NOT NULL,
	"target_role" text DEFAULT '' NOT NULL,
	"target_category" text DEFAULT '' NOT NULL,
	"target_priority" text DEFAULT '' NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"last_triggered_at" timestamp with time zone,
	"created_by" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_security_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"message_id" uuid,
	"account_id" uuid,
	"severity" text DEFAULT 'informational' NOT NULL,
	"classification" text DEFAULT 'suspicious' NOT NULL,
	"risk_score" integer DEFAULT 0 NOT NULL,
	"threat_types" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"explanation" text DEFAULT '' NOT NULL,
	"suspicious_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"attachment_risk" text DEFAULT 'none' NOT NULL,
	"authentication" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"acknowledged_by" text,
	"acknowledged_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	"resolution_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_settings" (
	"owner_user_id" text PRIMARY KEY NOT NULL,
	"ai_enabled" boolean DEFAULT true NOT NULL,
	"ai_provider" text DEFAULT 'vercel-ai-gateway' NOT NULL,
	"ai_model" text DEFAULT '' NOT NULL,
	"auto_process" boolean DEFAULT true NOT NULL,
	"auto_classify" boolean DEFAULT true NOT NULL,
	"auto_route" boolean DEFAULT true NOT NULL,
	"auto_tag" boolean DEFAULT true NOT NULL,
	"auto_task" boolean DEFAULT false NOT NULL,
	"auto_archive" boolean DEFAULT false NOT NULL,
	"auto_draft" boolean DEFAULT false NOT NULL,
	"auto_notify" boolean DEFAULT true NOT NULL,
	"summarization_enabled" boolean DEFAULT true NOT NULL,
	"extraction_enabled" boolean DEFAULT true NOT NULL,
	"sentiment_enabled" boolean DEFAULT true NOT NULL,
	"rag_indexing_enabled" boolean DEFAULT true NOT NULL,
	"attachment_analysis_enabled" boolean DEFAULT true NOT NULL,
	"confidence_threshold" real DEFAULT 0.6 NOT NULL,
	"notification_channels" jsonb DEFAULT '["in_app"]'::jsonb NOT NULL,
	"quiet_hours" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"digest_mode" text DEFAULT 'off' NOT NULL,
	"escalation_enabled" boolean DEFAULT false NOT NULL,
	"threat_scanning_enabled" boolean DEFAULT true NOT NULL,
	"attachment_scanning_enabled" boolean DEFAULT true NOT NULL,
	"url_analysis_enabled" boolean DEFAULT true NOT NULL,
	"sender_verification_enabled" boolean DEFAULT true NOT NULL,
	"quarantine_enabled" boolean DEFAULT true NOT NULL,
	"backup_frequency" text DEFAULT 'daily' NOT NULL,
	"backup_retention_days" integer DEFAULT 90 NOT NULL,
	"backup_encrypted" boolean DEFAULT true NOT NULL,
	"recovery_window_days" integer DEFAULT 30 NOT NULL,
	"restore_requires_approval" boolean DEFAULT true NOT NULL,
	"privacy" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"access_control" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_threads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"thread_key" text NOT NULL,
	"normalized_subject" text DEFAULT '' NOT NULL,
	"account_id" uuid,
	"company_id" uuid,
	"participants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"message_count" integer DEFAULT 0 NOT NULL,
	"unread_count" integer DEFAULT 0 NOT NULL,
	"first_received_at" timestamp with time zone,
	"last_received_at" timestamp with time zone,
	"primary_category" text DEFAULT 'Uncategorized' NOT NULL,
	"priority" text DEFAULT 'Normal' NOT NULL,
	"security_status" text DEFAULT 'not_scanned' NOT NULL,
	"has_open_action" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_workflow_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"event" text NOT NULL,
	"direction" text DEFAULT 'outbound' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"message_id" uuid,
	"account_id" uuid,
	"execution_id" text,
	"http_status" integer,
	"duration_ms" integer,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "group_company_master" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"company_id" text NOT NULL,
	"company_name" text NOT NULL,
	"group_name" text,
	"entity_type" text,
	"pan" text,
	"gstin" text,
	"group_code" text,
	"parent_company_name" text,
	"registered_address" text,
	"country" text,
	"pin_code" text,
	"contact_person" text,
	"contact_number" text,
	"email" text,
	"website" text,
	"group_structure_type" text,
	"incorporation_details" text,
	"remarks" text,
	"city" text,
	"state" text,
	"status" text DEFAULT 'Active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "organization_master_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"section_key" text NOT NULL,
	"record_id" text,
	"action" text NOT NULL,
	"summary" text NOT NULL,
	"actor_email" text NOT NULL,
	"before_data" jsonb,
	"after_data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "organization_master_companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"company_code" text NOT NULL,
	"legal_name" text NOT NULL,
	"trade_name" text,
	"entity_type" text NOT NULL,
	"previous_names" text,
	"incorporation_date" date,
	"commencement_date" date,
	"cin" text,
	"pan" text,
	"tan" text,
	"gstin" text,
	"pf_number" text,
	"esi_number" text,
	"website" text,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"registered_address_line1" text NOT NULL,
	"registered_address_line2" text,
	"city" text NOT NULL,
	"state" text NOT NULL,
	"postal_code" text NOT NULL,
	"country" text DEFAULT 'India' NOT NULL,
	"industry" text,
	"main_business_activity" text,
	"nic_codes" text,
	"fiscal_year" text,
	"accounting_currency" char(3) DEFAULT 'INR' NOT NULL,
	"group_code" text,
	"group_company_id" uuid,
	"group_relationship" text,
	"ownership_percentage" real,
	"relationship_manager" text,
	"status" text DEFAULT 'Active' NOT NULL,
	"record_status" text DEFAULT 'Draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "organization_master_import_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"section_key" text NOT NULL,
	"file_name" text DEFAULT '' NOT NULL,
	"total_rows" integer DEFAULT 0 NOT NULL,
	"inserted" integer DEFAULT 0 NOT NULL,
	"updated" integer DEFAULT 0 NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"actor_email" text DEFAULT '' NOT NULL,
	"error_summary" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "organization_master_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"section_key" text NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'Active' NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"search_text" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_master_records_section_check" CHECK ("organization_master_records"."section_key" in ('addresses', 'registrations', 'income-tax', 'roc-verification', 'incorporation', 'msme', 'governance', 'people', 'banking', 'licenses', 'documents', 'additional-documents', 'compliance', 'ai-intelligence'))
);

CREATE TABLE IF NOT EXISTS "rag_document_chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"chunk_index" integer NOT NULL,
	"page_start" integer,
	"page_end" integer,
	"section_title" text,
	"chunk_text" text NOT NULL,
	"embedding" vector(1536),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "rag_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"organization_id" uuid,
	"title" text NOT NULL,
	"original_filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"file_size" bigint DEFAULT 0 NOT NULL,
	"blob_pathname" text NOT NULL,
	"extracted_text" text DEFAULT '' NOT NULL,
	"document_type" text DEFAULT 'other' NOT NULL,
	"department" text,
	"financial_year" text,
	"processing_status" text DEFAULT 'uploaded' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"token" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	"ipAddress" text,
	"userAgent" text,
	"userId" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);

CREATE TABLE IF NOT EXISTS "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"emailVerified" boolean DEFAULT false NOT NULL,
	"image" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);

CREATE TABLE IF NOT EXISTS "user_rights_directory_users" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"userId" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"title" text NOT NULL,
	"department" text NOT NULL,
	"company" text NOT NULL,
	"role" text NOT NULL,
	"status" text DEFAULT 'Pending' NOT NULL,
	"mfa" boolean DEFAULT false NOT NULL,
	"lastSeen" text DEFAULT 'Invitation not sent' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "user_rights_grants" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"userId" text NOT NULL,
	"roleId" text NOT NULL,
	"accessSurface" text NOT NULL,
	"surfaceType" text NOT NULL,
	"permission" text NOT NULL,
	"decision" text NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "user_rights_roles" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"userId" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"scope" text NOT NULL,
	"description" text NOT NULL,
	"initials" text NOT NULL,
	"tone" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"createdAt" timestamp DEFAULT now(),
	"updatedAt" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "netfix_finance"."invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"company_id" uuid NOT NULL,
	"source" text NOT NULL,
	"gstin" text NOT NULL,
	"inv_no" text NOT NULL,
	"fy" text NOT NULL,
	"book_date" date NOT NULL,
	"taxable" numeric(18, 2) NOT NULL,
	"igst" numeric(18, 2) NOT NULL,
	"cgst" numeric(18, 2) NOT NULL,
	"sgst" numeric(18, 2) NOT NULL,
	"available" boolean NOT NULL
);

CREATE TABLE IF NOT EXISTS "netfix_finance"."lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"company_id" uuid NOT NULL,
	"statement_id" uuid NOT NULL,
	"fy" text NOT NULL,
	"book_date" date NOT NULL,
	"narration" text NOT NULL,
	"amount" numeric(18, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS "netfix_finance"."matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"company_id" uuid NOT NULL,
	"line_id" uuid NOT NULL,
	"voucher_id" uuid NOT NULL,
	"score" numeric NOT NULL,
	"dims" jsonb NOT NULL,
	"status" text NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone
);

CREATE TABLE IF NOT EXISTS "netfix_finance"."profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"company_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"settings" jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS "netfix_finance"."statements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"company_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"path" text NOT NULL,
	"format" text NOT NULL,
	"status" text NOT NULL,
	"fy" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "netfix_finance"."vouchers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"company_id" uuid NOT NULL,
	"vno" text NOT NULL,
	"fy" text NOT NULL,
	"book_date" date NOT NULL,
	"party" text NOT NULL,
	"ledger" text NOT NULL,
	"ref" text NOT NULL,
	"amount" numeric(18, 2) NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "account" ADD CONSTRAINT "account_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_account_company_mappings" ADD CONSTRAINT "email_account_company_mappings_account_id_email_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."email_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_account_company_mappings" ADD CONSTRAINT "email_account_company_mappings_company_id_organization_master_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."organization_master_companies"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_action_items" ADD CONSTRAINT "email_action_items_message_id_email_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."email_messages"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_action_items" ADD CONSTRAINT "email_action_items_company_id_organization_master_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."organization_master_companies"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_attachments" ADD CONSTRAINT "email_attachments_message_id_email_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."email_messages"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_attachments" ADD CONSTRAINT "email_attachments_account_id_email_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."email_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_attachments" ADD CONSTRAINT "email_attachments_company_id_organization_master_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."organization_master_companies"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_contacts" ADD CONSTRAINT "email_contacts_company_id_organization_master_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."organization_master_companies"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_drafts" ADD CONSTRAINT "email_drafts_message_id_email_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."email_messages"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_drafts" ADD CONSTRAINT "email_drafts_account_id_email_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."email_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_drafts" ADD CONSTRAINT "email_drafts_company_id_organization_master_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."organization_master_companies"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_intelligence" ADD CONSTRAINT "email_intelligence_message_id_email_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."email_messages"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_intelligence" ADD CONSTRAINT "email_intelligence_account_id_email_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."email_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_intelligence" ADD CONSTRAINT "email_intelligence_company_id_organization_master_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."organization_master_companies"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_jobs" ADD CONSTRAINT "email_jobs_account_id_email_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."email_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_knowledge_chunks" ADD CONSTRAINT "email_knowledge_chunks_message_id_email_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."email_messages"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_knowledge_chunks" ADD CONSTRAINT "email_knowledge_chunks_account_id_email_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."email_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_knowledge_chunks" ADD CONSTRAINT "email_knowledge_chunks_company_id_organization_master_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."organization_master_companies"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_account_id_email_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."email_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_company_id_organization_master_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."organization_master_companies"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_notifications" ADD CONSTRAINT "email_notifications_message_id_email_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."email_messages"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_notifications" ADD CONSTRAINT "email_notifications_alert_id_email_security_alerts_id_fk" FOREIGN KEY ("alert_id") REFERENCES "public"."email_security_alerts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_security_alerts" ADD CONSTRAINT "email_security_alerts_message_id_email_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."email_messages"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_security_alerts" ADD CONSTRAINT "email_security_alerts_account_id_email_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."email_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_threads" ADD CONSTRAINT "email_threads_account_id_email_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."email_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "email_threads" ADD CONSTRAINT "email_threads_company_id_organization_master_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."organization_master_companies"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "session" ADD CONSTRAINT "session_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "account_provider_account_unique" ON "account" USING btree ("providerId","accountId");

CREATE UNIQUE INDEX IF NOT EXISTS "email_account_company_mappings_owner_account_company_uq" ON "email_account_company_mappings" USING btree ("owner_user_id","account_id","company_id");

CREATE INDEX IF NOT EXISTS "email_mappings_owner_company_idx" ON "email_account_company_mappings" USING btree ("owner_user_id","company_id");

CREATE UNIQUE INDEX IF NOT EXISTS "email_accounts_owner_address_uq" ON "email_accounts" USING btree ("owner_user_id","email_address");

CREATE INDEX IF NOT EXISTS "email_accounts_owner_created_idx" ON "email_accounts" USING btree ("owner_user_id","created_at");

CREATE UNIQUE INDEX IF NOT EXISTS "email_action_items_dedupe_uq" ON "email_action_items" USING btree ("owner_user_id","dedupe_key");

CREATE INDEX IF NOT EXISTS "email_action_items_owner_status_idx" ON "email_action_items" USING btree ("owner_user_id","status","due_at");

CREATE INDEX IF NOT EXISTS "email_attachments_message_idx" ON "email_attachments" USING btree ("message_id");

CREATE INDEX IF NOT EXISTS "email_attachments_owner_risk_idx" ON "email_attachments" USING btree ("owner_user_id","risk_level");

CREATE UNIQUE INDEX IF NOT EXISTS "email_attachments_message_hash_uq" ON "email_attachments" USING btree ("message_id","sha256");

CREATE INDEX IF NOT EXISTS "email_audit_logs_owner_idx" ON "email_audit_logs" USING btree ("owner_user_id","created_at" DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS "email_audit_logs_action_idx" ON "email_audit_logs" USING btree ("owner_user_id","action");

CREATE UNIQUE INDEX IF NOT EXISTS "email_contacts_owner_address_uq" ON "email_contacts" USING btree ("owner_user_id","email_address");

CREATE INDEX IF NOT EXISTS "email_contacts_owner_company_idx" ON "email_contacts" USING btree ("owner_user_id","company_id");

CREATE INDEX IF NOT EXISTS "email_drafts_owner_status_idx" ON "email_drafts" USING btree ("owner_user_id","status","updated_at" DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS "email_drafts_message_idx" ON "email_drafts" USING btree ("message_id");

CREATE UNIQUE INDEX IF NOT EXISTS "email_intelligence_message_uq" ON "email_intelligence" USING btree ("message_id");

CREATE INDEX IF NOT EXISTS "email_intelligence_owner_idx" ON "email_intelligence" USING btree ("owner_user_id","created_at" DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS "email_intelligence_review_idx" ON "email_intelligence" USING btree ("owner_user_id","needs_review");

CREATE INDEX IF NOT EXISTS "email_jobs_owner_idx" ON "email_jobs" USING btree ("owner_user_id","job_type","created_at" DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS "email_jobs_status_idx" ON "email_jobs" USING btree ("owner_user_id","status");

CREATE UNIQUE INDEX IF NOT EXISTS "email_knowledge_chunks_message_index_uq" ON "email_knowledge_chunks" USING btree ("message_id","chunk_index");

CREATE INDEX IF NOT EXISTS "email_knowledge_chunks_owner_idx" ON "email_knowledge_chunks" USING btree ("owner_user_id","company_id");

CREATE UNIQUE INDEX IF NOT EXISTS "email_messages_owner_account_provider_uq" ON "email_messages" USING btree ("owner_user_id","account_id","provider_message_id");

CREATE INDEX IF NOT EXISTS "email_messages_owner_received_idx" ON "email_messages" USING btree ("owner_user_id","received_at");

CREATE INDEX IF NOT EXISTS "email_messages_owner_folder_idx" ON "email_messages" USING btree ("owner_user_id","folder","received_at" DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS "email_messages_owner_category_idx" ON "email_messages" USING btree ("owner_user_id","category");

CREATE INDEX IF NOT EXISTS "email_messages_owner_security_idx" ON "email_messages" USING btree ("owner_user_id","security_status");

CREATE INDEX IF NOT EXISTS "email_messages_owner_company_idx" ON "email_messages" USING btree ("owner_user_id","company_id");

CREATE INDEX IF NOT EXISTS "email_messages_fingerprint_idx" ON "email_messages" USING btree ("owner_user_id","content_fingerprint");

CREATE INDEX IF NOT EXISTS "email_messages_thread_idx" ON "email_messages" USING btree ("owner_user_id","thread_uuid");

CREATE INDEX IF NOT EXISTS "email_messages_ai_status_idx" ON "email_messages" USING btree ("owner_user_id","ai_status");

CREATE UNIQUE INDEX IF NOT EXISTS "email_notifications_dedupe_uq" ON "email_notifications" USING btree ("owner_user_id","dedupe_key");

CREATE INDEX IF NOT EXISTS "email_notifications_recipient_idx" ON "email_notifications" USING btree ("recipient_user_id","created_at" DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS "email_notifications_priority_idx" ON "email_notifications" USING btree ("owner_user_id","priority","delivery_status");

CREATE INDEX IF NOT EXISTS "email_rules_owner_idx" ON "email_rules" USING btree ("owner_user_id","enabled","priority_order");

CREATE UNIQUE INDEX IF NOT EXISTS "email_rules_owner_name_uq" ON "email_rules" USING btree ("owner_user_id","name");

CREATE INDEX IF NOT EXISTS "email_security_alerts_owner_idx" ON "email_security_alerts" USING btree ("owner_user_id","created_at" DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS "email_security_alerts_status_idx" ON "email_security_alerts" USING btree ("owner_user_id","status");

CREATE UNIQUE INDEX IF NOT EXISTS "email_security_alerts_message_uq" ON "email_security_alerts" USING btree ("owner_user_id","message_id");

CREATE UNIQUE INDEX IF NOT EXISTS "email_threads_owner_key_uq" ON "email_threads" USING btree ("owner_user_id","thread_key");

CREATE INDEX IF NOT EXISTS "email_threads_owner_last_idx" ON "email_threads" USING btree ("owner_user_id","last_received_at" DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS "email_workflow_runs_owner_created_idx" ON "email_workflow_runs" USING btree ("owner_user_id","created_at");

CREATE UNIQUE INDEX IF NOT EXISTS "group_company_master_owner_company_id_idx" ON "group_company_master" USING btree ("owner_user_id","company_id");

CREATE UNIQUE INDEX IF NOT EXISTS "group_company_master_owner_group_code_idx" ON "group_company_master" USING btree ("owner_user_id","group_code");

CREATE INDEX IF NOT EXISTS "organization_master_audit_lookup_idx" ON "organization_master_audit_logs" USING btree ("owner_user_id","organization_id","created_at" DESC NULLS LAST);

CREATE UNIQUE INDEX IF NOT EXISTS "organization_master_companies_owner_code_uq" ON "organization_master_companies" USING btree ("owner_user_id","company_code");

CREATE UNIQUE INDEX IF NOT EXISTS "organization_master_companies_owner_pan_uq" ON "organization_master_companies" USING btree ("owner_user_id","pan") WHERE "organization_master_companies"."pan" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "organization_master_companies_group_idx" ON "organization_master_companies" USING btree ("owner_user_id","group_company_id");

CREATE INDEX IF NOT EXISTS "organization_master_import_batches_lookup_idx" ON "organization_master_import_batches" USING btree ("owner_user_id","organization_id","created_at" DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS "organization_master_records_lookup_idx" ON "organization_master_records" USING btree ("owner_user_id","organization_id","section_key","updated_at" DESC NULLS LAST);

CREATE UNIQUE INDEX IF NOT EXISTS "rag_document_chunks_document_index_uq" ON "rag_document_chunks" USING btree ("document_id","chunk_index");

CREATE INDEX IF NOT EXISTS "rag_document_chunks_document_user_idx" ON "rag_document_chunks" USING btree ("document_id","user_id");

CREATE INDEX IF NOT EXISTS "rag_documents_owner_created_idx" ON "rag_documents" USING btree ("user_id","created_at" DESC NULLS LAST);

CREATE UNIQUE INDEX IF NOT EXISTS "user_rights_directory_owner_email_unique" ON "user_rights_directory_users" USING btree ("userId","email");

CREATE UNIQUE INDEX IF NOT EXISTS "user_rights_grant_unique" ON "user_rights_grants" USING btree ("userId","roleId","accessSurface","permission");

CREATE UNIQUE INDEX IF NOT EXISTS "user_rights_role_owner_name_unique" ON "user_rights_roles" USING btree ("userId","name");
