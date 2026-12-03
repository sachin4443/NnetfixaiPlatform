'use client'

/**
 * GST Intelligence reuses the NETFIX visual primitives established by the Email
 * and Property Intelligence modules so all three read as one product. Only the
 * GST-specific tone mappings and statutory number formatters are added here.
 */
export {
  Badge,
  BarRow,
  Button,
  Card,
  CardHeader,
  Empty,
  ErrorNotice,
  Field,
  Loading,
  Metric,
  ViewHeader,
  inputClass,
  statusTone,
  severityTone,
  titleCase,
  type Tone,
} from '@/components/email-intelligence/primitives'

import type { Tone } from '@/components/email-intelligence/primitives'

/** Overall and category risk levels produced by the engines. */
export function riskTone(level: string): Tone {
  switch (String(level).toUpperCase()) {
    case 'LOW': return 'success'
    case 'MEDIUM': return 'info'
    case 'HIGH': return 'warning'
    case 'CRITICAL': return 'danger'
    default: return 'neutral'
  }
}

/** The eight statuses a 100-dimensional audit finding can resolve to. */
export function dimensionTone(status: string): Tone {
  switch (status) {
    case 'No issue': return 'success'
    case 'Observation': return 'info'
    case 'Not evaluated': return 'muted'
    case 'Insufficient evidence':
    case 'Missing evidence': return 'warning'
    case 'Data mismatch':
    case 'Potential defect': return 'warning'
    case 'Confirmed defect': return 'danger'
    case 'Requires professional review': return 'info'
    default: return 'neutral'
  }
}

/** Verification of a rate, provision or source against an official record. */
export function verificationTone(status: string): Tone {
  switch (String(status).toUpperCase()) {
    case 'VERIFIED':
    case 'VERIFIED_AGAINST_OFFICIAL_SOURCE':
    case 'EMBEDDED': return 'success'
    case 'PENDING':
    case 'PENDING_INGESTION':
    case 'STALE':
    case 'PARTIAL': return 'warning'
    case 'UNVERIFIED':
    case 'FAILED':
    case 'REJECTED': return 'danger'
    case 'NOT_ASSESSED':
    case 'UNKNOWN': return 'muted'
    default: return 'neutral'
  }
}

/** Publication workflow states for an automatic legal update. */
export function publicationTone(state: string): Tone {
  switch (String(state).toUpperCase()) {
    case 'PUBLISHED': return 'success'
    case 'REVIEW_PENDING':
    case 'QUEUED':
    case 'DETECTED': return 'warning'
    case 'REJECTED': return 'danger'
    case 'IGNORED':
    case 'SUPERSEDED': return 'muted'
    default: return 'neutral'
  }
}

/** Reconciliation and ITC eligibility outcomes. */
export function matchTone(status: string): Tone {
  switch (String(status).toUpperCase()) {
    case 'MATCHED':
    case 'RESOLVED':
    case 'ELIGIBLE': return 'success'
    case 'PARTIALLY_ELIGIBLE':
    case 'MISMATCH':
    case 'ONLY_IN_2B':
    case 'REQUIRES_REVIEW': return 'warning'
    case 'ONLY_IN_BOOKS':
    case 'INELIGIBLE':
    case 'BLOCKED': return 'danger'
    case 'PENDING': return 'info'
    default: return 'neutral'
  }
}

/** Indian currency, whole rupees, with a dash when nothing is recorded. */
export function formatCurrency(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return String(value)
  return `₹${parsed.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
}

/** Indian currency with paise, for statutory computations that must be exact. */
export function formatAmount(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return String(value)
  return `₹${parsed.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function formatNumber(value: unknown, fractionDigits = 2): string {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return String(value)
  return parsed.toLocaleString('en-IN', { maximumFractionDigits: fractionDigits })
}

export function formatDate(value: unknown): string {
  if (!value) return '—'
  const text = String(value)
  return text.length >= 10 ? text.slice(0, 10) : text
}

/** A rate as the taxpayer writes it: `18%`, not `0.18` or `18.00`. */
export function formatRate(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return String(value)
  return `${parsed.toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`
}
