import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { MCP_PROTOCOL_VERSION, MCP_SCHEMA_VERSION, callMcpTool, listMcpTools } from '@/lib/gst-intelligence/mcp'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

type RpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }

/**
 * The private GST MCP server over Streamable HTTP (JSON-RPC 2.0): initialize,
 * tools/list and tools/call. The caller is the signed-in user (session
 * cookie); actor and organisation come from the session, never from the
 * arguments.
 */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  const message = await request.json().catch(() => null) as RpcRequest | null
  const reply = (body: Record<string, unknown>) => NextResponse.json({ jsonrpc: '2.0', id: message?.id ?? null, ...body })
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return reply({ error: { code: -32600, message: 'Invalid JSON-RPC request' } })
  if (message.method.startsWith('notifications/')) return new NextResponse(null, { status: 202 })
  switch (message.method) {
    case 'initialize':
      return reply({ result: { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'netfix-gst-intelligence', version: MCP_SCHEMA_VERSION }, instructions: 'GST Intelligence tools. Results are drafts or analyses; filing, payment, posting and publication are not available through MCP.' } })
    case 'ping':
      return reply({ result: {} })
    case 'tools/list':
      return reply({ result: { tools: listMcpTools() } })
    case 'tools/call': {
      const name = String(message.params?.name ?? '')
      try {
        const { correlationId, result } = await callMcpTool(actor, name, message.params?.arguments)
        return reply({ result: { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: { result }, isError: false, _meta: { correlationId } } })
      } catch (error) {
        const text = error instanceof Error && error.name === 'GstRecordError' ? error.message : 'The tool could not complete.'
        if (!(error instanceof Error && error.name === 'GstRecordError')) console.error('GST MCP tool failed:', name, error instanceof Error ? error.message : error)
        return reply({ result: { content: [{ type: 'text', text }], isError: true } })
      }
    }
    default:
      return reply({ error: { code: -32601, message: `Method ${message.method} not found` } })
  }
}

/** Server description for the MCP Integrations screen. */
async function handleGET(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  return NextResponse.json({ endpoint: '/api/gst-intelligence/mcp', transport: 'Streamable HTTP (JSON-RPC 2.0)', protocolVersion: MCP_PROTOCOL_VERSION, schemaVersion: MCP_SCHEMA_VERSION, tools: listMcpTools() })
}

export const POST = withTenant(handlePOST)
export const GET = withTenant(handleGET)
