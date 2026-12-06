import 'server-only'
import { NextResponse } from 'next/server'
import { GstRecordError } from './crud'

/** JSON error for a GST workflow: the workflow's own message for expected refusals, a plain one otherwise (detail stays in the server log). */
export function workflowError(error: unknown, label: string) {
  if (error instanceof GstRecordError) return NextResponse.json({ error: error.message }, { status: error.status })
  console.error(`GST ${label} failed:`, error instanceof Error ? error.message : error)
  return NextResponse.json({ error: `The ${label} could not be completed. Try again, or contact your administrator.` }, { status: 500 })
}

/** Record CRUD errors: validation messages and their details go back; anything else is logged. */
export function recordError(error: unknown) {
  if (error instanceof GstRecordError) return NextResponse.json({ error: error.message, details: error.details ?? null }, { status: error.status })
  console.error('GST record operation failed:', error instanceof Error ? error.message.slice(0, 500) : error)
  return NextResponse.json({ error: 'The record could not be saved. Try again, or contact your administrator.' }, { status: 500 })
}

export async function fileFrom(form: FormData, key: string): Promise<{ name: string; buffer: Buffer } | null> {
  const value = form.get(key)
  if (!value || typeof value === 'string') return null
  const file = value as File
  return { name: file.name, buffer: Buffer.from(await file.arrayBuffer()) }
}

export function optional(value: FormDataEntryValue | unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}
