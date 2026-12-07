/**
 * Server start-up hook (Next.js instrumentation). Starts the official-source
 * monitor of the GST engine in the Node.js server only. Set
 * GST_SOURCE_MONITOR=off to run scans only from the cron endpoint or by hand.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  if (process.env.GST_SOURCE_MONITOR === 'off') return
  const { startMonitorScheduler } = await import('./lib/gst-intelligence/monitor-scheduler')
  startMonitorScheduler()
}
