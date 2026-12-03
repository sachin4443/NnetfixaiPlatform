'use client'

import { Building2 } from 'lucide-react'
import { CompanyIntelligencePanel } from './analytics-view'
import { ViewHeader } from './primitives'

/**
 * Company intelligence as its own nav destination. It reuses the analytics panel
 * rather than re-querying, so the per-entity numbers can never drift from the
 * aggregate report.
 */
export function CompanyView() {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 lg:px-9">
      <ViewHeader
        eyebrow="V-INTEL MAIL · COMPANY INTELLIGENCE"
        title="Company intelligence"
        description="Mail attributed to each legal entity from the organisation master, matched on sender domain and mailbox mapping."
      >
        <span className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 text-[10px] font-semibold text-slate-500">
          <Building2 className="size-3.5 text-primary" />
          Linked to the organisation master
        </span>
      </ViewHeader>
      <CompanyIntelligencePanel />
    </div>
  )
}
