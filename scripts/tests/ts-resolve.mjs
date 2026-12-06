// Lets plain Node (--experimental-strip-types) run the TypeScript help modules: adds ".ts" to extension-less imports and maps "@/".
import { register } from 'node:module'
import { pathToFileURL } from 'node:url'
const root = pathToFileURL(process.cwd() + '/').href
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('@/')) specifier = ${JSON.stringify(root)} + specifier.slice(2)
  if ((specifier.startsWith('.') || specifier.startsWith('file:')) && !/\\.[cm]?[jt]sx?$/.test(specifier)) {
    try { return await next(specifier + '.ts', context) } catch {}
  }
  return next(specifier, context)
}`))
