// nodemailer 10 ships without bundled types and @types/nodemailer could not be
// installed in this environment, so only the surface the app uses is declared.
declare module 'nodemailer' {
  export type SentMessageInfo = { messageId: string; accepted: unknown[]; rejected: unknown[]; response?: string }
  export type Transporter = {
    verify(): Promise<true>
    sendMail(message: Record<string, unknown>): Promise<SentMessageInfo>
    close(): void
  }
  export function createTransport(options: Record<string, unknown>): Transporter
  const nodemailer: { createTransport: typeof createTransport }
  export default nodemailer
}
