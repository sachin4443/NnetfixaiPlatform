'use client'

/**
 * Property Intelligence reuses the NETFIX visual primitives already established
 * by the Email Intelligence module so the two read as one product. Only the
 * property-specific tone mappings are added here.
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

/** Overall and category risk levels produced by the 100-dimensional engine. */
export function riskTone(level: string): Tone {
  switch (level.toLowerCase()) {
    case 'low': return 'success'
    case 'medium': return 'info'
    case 'high': return 'warning'
    case 'critical': return 'danger'
    default: return 'neutral'
  }
}

/** The eight finding statuses a dimension can resolve to. */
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

/** Compliance rule outcome tones. */
export function complianceTone(result: string): Tone {
  switch (result) {
    case 'Compliant': return 'success'
    case 'Partially compliant': return 'info'
    case 'Requires professional review': return 'info'
    case 'Non-compliant': return 'danger'
    case 'Insufficient data': return 'warning'
    case 'Not applicable': return 'muted'
    default: return 'neutral'
  }
}

/** Document approval and verification tones. */
export function approvalTone(status: string): Tone {
  switch (status) {
    case 'Approved':
    case 'Verified against original':
    case 'Verified against official source':
    case 'Clear':
    case 'Match': return 'success'
    case 'Pending approval':
    case 'Pending review':
    case 'Submitted':
    case 'Pending': return 'warning'
    case 'Rejected':
    case 'Mismatch found':
    case 'Mismatch':
    case 'Adverse':
    case 'Restriction identified': return 'danger'
    case 'Requires correction':
    case 'Partially matched': return 'warning'
    default: return 'neutral'
  }
}

/** Formats an extent with its unit, keeping a dash when nothing is recorded. */
export function formatExtent(value: unknown, unit?: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return String(value)
  const suffix = unit ? String(unit).replaceAll('_', ' ') : ''
  return `${parsed.toLocaleString('en-IN', { maximumFractionDigits: 2 })}${suffix ? ` ${suffix}` : ''}`
}

/** Indian currency formatting used across the financial surfaces. */
export function formatCurrency(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return String(value)
  return `₹${parsed.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
}

export function formatDate(value: unknown): string {
  if (!value) return '—'
  const text = String(value)
  return text.length >= 10 ? text.slice(0, 10) : text
}
