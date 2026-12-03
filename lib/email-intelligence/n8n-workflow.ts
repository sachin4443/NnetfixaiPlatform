import 'server-only'

/**
 * Builds an importable n8n workflow that pairs with V-INTEL MAIL:
 *
 *   Webhook → Verify signature → Route by event ─┬─ email.received → Classify
 *                                                 ├─ security.alert → Escalation task
 *                                                 ├─ task.created   → Acknowledge
 *                                                 └─ other          → Acknowledge
 *                                → Sign callback → POST callback
 *
 * The signing secret is never embedded: n8n reads it from the
 * NETFIX_SIGNING_SECRET environment variable.
 */
export const N8N_FLOW_STEPS = [
  { node: 'Webhook', type: 'Trigger', detail: 'Receives signed POSTs from V-INTEL MAIL on your webhook path.' },
  { node: 'Verify signature', type: 'Code', detail: 'Recomputes HMAC-SHA256 over timestamp.body and rejects stale (>5 min) or forged events.' },
  { node: 'Route by event', type: 'Switch', detail: 'Branches on email.received, security.alert, task.created, and everything else.' },
  { node: 'Build action', type: 'Code', detail: 'Turns each event into a callback: classify, create_task, draft_reply or ack.' },
  { node: 'Sign callback', type: 'Code', detail: 'Signs the callback body with the same secret and a fresh timestamp.' },
  { node: 'POST callback', type: 'HTTP Request', detail: 'Calls back into V-INTEL MAIL. Replies land as drafts awaiting approval — n8n never sends mail.' },
] as const

const VERIFY_JS = `const crypto = require('crypto');
const secret = $env.NETFIX_SIGNING_SECRET;
if (!secret) throw new Error('Set NETFIX_SIGNING_SECRET in the n8n environment.');
const item = $input.first().json;
const headers = item.headers || {};
const ts = headers['x-netfix-timestamp'];
const sig = headers['x-netfix-signature'];
const body = JSON.stringify(item.body);
if (!ts || !sig || Math.abs(Date.now() - Number(ts)) > 5 * 60 * 1000) throw new Error('Stale or unsigned event.');
const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(ts + '.' + body).digest('hex');
if (expected.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) throw new Error('Invalid signature.');
return [{ json: item.body }];`

const CLASSIFY_JS = `const event = $input.first().json;
const msg = event.data || {};
const text = ((msg.subject || '') + ' ' + (msg.preview || '')).toLowerCase();
const urgent = /urgent|asap|immediately|deadline|court|notice/.test(text);
return [{ json: {
  action: 'classify',
  messageId: msg.messageId,
  priority: urgent ? 'Urgent' : (msg.priority || 'Normal'),
  executionId: $execution.id,
} }];`

const ALERT_JS = `const event = $input.first().json;
const alert = event.data || {};
return [{ json: {
  action: 'create_task',
  messageId: alert.messageId || undefined,
  title: 'Review security alert: ' + (alert.title || alert.alertType || 'suspicious message'),
  description: alert.summary || 'Raised automatically by n8n from a V-INTEL MAIL security alert.',
  priority: 'P1',
  executionId: $execution.id,
} }];`

const ACK_JS = `const event = $input.first().json;
return [{ json: { action: 'ack', messageId: event.data && event.data.messageId || undefined, executionId: $execution.id } }];`

const SIGN_JS = `const crypto = require('crypto');
const secret = $env.NETFIX_SIGNING_SECRET;
const payload = $input.first().json;
const body = JSON.stringify(payload);
const timestamp = String(Date.now());
const signature = 'sha256=' + crypto.createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex');
return [{ json: { body, timestamp, signature } }];`

export function buildN8nWorkflow(input: { webhookPath: string; callbackUrl: string }) {
  const path = input.webhookPath.replace(/^\/+/, '') || 'netfix-mail'
  const code = (name: string, jsCode: string, position: [number, number]) => ({
    id: name.toLowerCase().replace(/[^a-z]+/g, '-'),
    name,
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position,
    parameters: { jsCode },
  })

  const nodes = [
    {
      id: 'webhook',
      name: 'Webhook',
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: [0, 300],
      webhookId: path,
      parameters: { httpMethod: 'POST', path, responseMode: 'onReceived', options: {} },
    },
    code('Verify signature', VERIFY_JS, [220, 300]),
    {
      id: 'route-by-event',
      name: 'Route by event',
      type: 'n8n-nodes-base.switch',
      typeVersion: 3,
      position: [440, 300],
      parameters: {
        mode: 'expression',
        numberOutputs: 4,
        output: "={{ Math.max(['email.received','security.alert','task.created'].indexOf($json.event), -1) === -1 ? 3 : ['email.received','security.alert','task.created'].indexOf($json.event) }}",
      },
    },
    code('Classify email', CLASSIFY_JS, [680, 120]),
    code('Escalation task', ALERT_JS, [680, 300]),
    code('Acknowledge task', ACK_JS, [680, 480]),
    code('Acknowledge other', ACK_JS, [680, 640]),
    code('Sign callback', SIGN_JS, [920, 380]),
    {
      id: 'post-callback',
      name: 'POST callback',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      position: [1140, 380],
      parameters: {
        method: 'POST',
        url: input.callbackUrl,
        sendHeaders: true,
        headerParameters: {
          parameters: [
            { name: 'content-type', value: 'application/json' },
            { name: 'x-netfix-timestamp', value: '={{ $json.timestamp }}' },
            { name: 'x-netfix-signature', value: '={{ $json.signature }}' },
          ],
        },
        sendBody: true,
        contentType: 'raw',
        rawContentType: 'application/json',
        body: '={{ $json.body }}',
        options: { timeout: 10000 },
      },
    },
  ]

  const to = (node: string) => [{ node, type: 'main', index: 0 }]
  return {
    name: 'NETFIX V-INTEL MAIL — Email automation',
    nodes,
    connections: {
      Webhook: { main: [to('Verify signature')] },
      'Verify signature': { main: [to('Route by event')] },
      'Route by event': { main: [to('Classify email'), to('Escalation task'), to('Acknowledge task'), to('Acknowledge other')] },
      'Classify email': { main: [to('Sign callback')] },
      'Escalation task': { main: [to('Sign callback')] },
      'Acknowledge task': { main: [to('Sign callback')] },
      'Acknowledge other': { main: [to('Sign callback')] },
      'Sign callback': { main: [to('POST callback')] },
    },
    settings: { executionOrder: 'v1' },
    meta: { templateCredsSetupCompleted: true, source: 'netfix-v-intel-mail' },
  }
}
