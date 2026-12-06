import { z } from 'zod'

export const connectionSchema = z.object({
  name: z.string().trim().min(2).max(100),
  host: z.string().trim().min(1).max(253).regex(/^[A-Za-z0-9.-]+$/, 'Computer name or IP address only (no http:// or path).'),
  port: z.coerce.number().int().min(1).max(65535).default(9000),
  tallyCompany: z.string().trim().max(200).optional().default(''),
  companyId: z.union([z.literal(''), z.string().uuid()]).optional().default(''),
  syncFrom: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional().default(''),
  enabled: z.boolean().optional().default(true),
})
