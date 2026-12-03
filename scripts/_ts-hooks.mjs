// Resolve hook so standalone scripts can import the app's TypeScript modules
// (Node 22+ strips the types): maps "@/..." to the project root and adds the
// missing ".ts" / "/index.ts" that the app's extension-less imports leave out.
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function withExtension(file) {
  for (const candidate of [file, `${file}.ts`, `${file}.tsx`, `${file}.js`, path.join(file, 'index.ts'), path.join(file, 'index.js')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

export async function resolve(specifier, context, nextResolve) {
  let file = null
  if (specifier.startsWith('@/')) file = withExtension(path.join(root, specifier.slice(2)))
  else if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parent = fileURLToPath(context.parentURL)
    if (parent.endsWith('.ts') || parent.endsWith('.tsx')) file = withExtension(path.resolve(path.dirname(parent), specifier))
  }
  if (file) return nextResolve(pathToFileURL(file).href, context)
  return nextResolve(specifier, context)
}

// Compile .ts with the project's TypeScript, so this works on any Node 20+
// (not only versions with built-in type stripping).
let ts = null
export async function load(url, context, nextLoad) {
  if (url.startsWith('file:') && /\.tsx?$/.test(url)) {
    ts ??= (await import('typescript')).default
    const { readFile } = await import('node:fs/promises')
    const source = await readFile(fileURLToPath(url), 'utf8')
    const output = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, verbatimModuleSyntax: false },
    })
    return { format: 'module', source: output.outputText, shortCircuit: true }
  }
  return nextLoad(url, context)
}
