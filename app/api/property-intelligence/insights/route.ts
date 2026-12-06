import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { crudContext, engineActor, resolvePropertyActor } from '@/lib/property-intelligence/api-context'
import { ensurePropertyIntelligenceSchema } from '@/lib/property-intelligence/ddl'
import {
  buildTimeline,
  computePortfolioInsights,
  detectContradictions,
  documentCoverage,
  extentReconciliation,
  verificationChecklist,
} from '@/lib/property-intelligence/engines'
import { loadPropertyContext } from '@/lib/property-intelligence/property-context'
import { DIMENSIONS, COMBINATORIAL_ANALYSES, RISK_CATEGORIES } from '@/lib/property-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

const SURFACES = new Set([
  'dashboard', 'timeline', 'contradictions', 'verification', 'reconciliation',
  'documents', 'dimensions', 'compliance', 'risk', 'audit', 'combinatorial',
])

/**
 * Read-only analytical surfaces. Every one of them is computed from the same
 * property snapshot, so the dashboard, the timeline, the contradiction matrix
 * and the report can never disagree about the underlying evidence.
 */
async function handleGET(request: NextRequest) {
  const actor = await resolvePropertyActor(request)
  if (!actor) return apiAuthError(request)
  await ensurePropertyIntelligenceSchema()

  const searchParams = request.nextUrl.searchParams
  const surface = searchParams.get('surface') ?? 'dashboard'
  if (!SURFACES.has(surface)) return NextResponse.json({ error: 'Unknown analytical surface' }, { status: 400 })

  const context = crudContext(actor, searchParams)
  const propertyId = context.propertyId

  if (surface === 'dashboard') {
    return NextResponse.json({ surface, insights: await computePortfolioInsights(engineActor(actor, context.companyId)) })
  }

  if (surface === 'combinatorial') {
    return NextResponse.json({ surface, analyses: COMBINATORIAL_ANALYSES, dimensions: DIMENSIONS, riskCategories: RISK_CATEGORIES })
  }

  if (!propertyId) return NextResponse.json({ error: 'Select a property first' }, { status: 400 })

  const snapshot = await loadPropertyContext(propertyId, actor.userId)
  if (!snapshot.property) return NextResponse.json({ error: 'Property not found' }, { status: 404 })

  switch (surface) {
    case 'timeline':
      return NextResponse.json({ surface, events: buildTimeline(snapshot) })
    case 'contradictions':
      return NextResponse.json({ surface, contradictions: detectContradictions(snapshot) })
    case 'verification':
      return NextResponse.json({ surface, checklist: verificationChecklist(snapshot) })
    case 'reconciliation':
      return NextResponse.json({ surface, reconciliation: extentReconciliation(snapshot) })
    case 'documents':
      return NextResponse.json({ surface, coverage: documentCoverage(snapshot), documents: snapshot.documents })
    case 'dimensions': {
      const findings = await db.execute(
        sql`select dimension_code, dimension_label, dimension_group, finding_kind, status, score, finding,
                   evidence, missing_evidence, requires_professional_review
            from dimension_findings
            where owner_user_id = ${actor.userId} and property_id = ${propertyId}
            order by dimension_code asc`,
      )
      const assessment = await db.execute(
        sql`select * from risk_assessments where owner_user_id = ${actor.userId} and property_id = ${propertyId}
            order by assessment_date desc limit 1`,
      )
      return NextResponse.json({
        surface,
        assessment: assessment.rows[0] ?? null,
        findings: findings.rows,
        dimensions: DIMENSIONS,
        contradictions: detectContradictions(snapshot),
      })
    }
    case 'compliance': {
      const findings = await db.execute(
        sql`select rule_code, rule_name, legal_provision, authority_key, result, severity, expected_value,
                   actual_value, variance, evidence_reference, professional_review_required, reviewed_by, corrective_action
            from compliance_findings
            where owner_user_id = ${actor.userId} and property_id = ${propertyId}
            order by rule_code asc`,
      )
      const evaluation = await db.execute(
        sql`select * from compliance_evaluations where owner_user_id = ${actor.userId} and property_id = ${propertyId}
            order by evaluation_date desc limit 1`,
      )
      return NextResponse.json({ surface, evaluation: evaluation.rows[0] ?? null, findings: findings.rows })
    }
    case 'risk': {
      const assessment = await db.execute(
        sql`select * from risk_assessments where owner_user_id = ${actor.userId} and property_id = ${propertyId}
            order by assessment_date desc limit 1`,
      )
      return NextResponse.json({
        surface,
        assessment: assessment.rows[0] ?? null,
        contradictions: detectContradictions(snapshot),
        reconciliation: extentReconciliation(snapshot),
        checklist: verificationChecklist(snapshot),
      })
    }
    case 'audit': {
      const logs = await db.execute(
        sql`select action, entity_type, entity_id, summary, actor_email, created_at
            from property_audit_logs
            where owner_user_id = ${actor.userId} and property_id = ${propertyId}
            order by created_at desc limit 200`,
      )
      return NextResponse.json({ surface, logs: logs.rows })
    }
    default:
      return NextResponse.json({ error: 'Unknown analytical surface' }, { status: 400 })
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
