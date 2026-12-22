import { app, net } from 'electron'
import { createHash } from 'crypto'
import fs from 'fs/promises'
import path from 'path'
import type { PythonPlan } from '../../../shared/types/markdxPython'

// Python runs in Pyodide, which ships inside the app. Its data packages (numpy,
// pandas, matplotlib and what they need) are not in the installer: they are
// downloaded once, after the user agrees, from the official Pyodide host, and
// kept in the app's data folder. Every file is checked against the SHA-256 in
// the lock file that ships with the app, so the host is not trusted blindly.

export const PYODIDE_HOST = 'https://cdn.jsdelivr.net/pyodide'
const BUNDLE = ['numpy', 'pandas', 'matplotlib']
const FILE_NAME = /^[A-Za-z0-9._+-]+\.whl$/

interface LockPackage {
  name: string
  file_name: string
  sha256: string
  depends: string[]
}
interface Lock {
  info: { python: string }
  packages: Record<string, LockPackage>
}

let cached: { dir: string; version: string; lock: Lock } | undefined

/** Where Pyodide's own files are: inside the app's `pyodide` package. */
export const runtimeDir = async(): Promise<{ dir: string; version: string; lock: Lock }> => {
  if (!cached) {
    const dir = path.dirname(require.resolve('pyodide'))
    const lock = JSON.parse(await fs.readFile(path.join(dir, 'pyodide-lock.json'), 'utf8')) as Lock
    const { version } = JSON.parse(await fs.readFile(path.join(dir, 'package.json'), 'utf8')) as { version: string }
    cached = { dir, version, lock }
  }
  return cached
}

export const cacheDir = async(): Promise<string> =>
  path.join(app.getPath('userData'), 'markdx-pyodide', (await runtimeDir()).version)

/** The bundle and everything it depends on, in the lock file's own words. */
const closure = (lock: Lock): LockPackage[] => {
  const seen = new Map<string, LockPackage>()
  const visit = (name: string): void => {
    const pkg = lock.packages[name]
    if (!pkg || seen.has(name)) return
    seen.set(name, pkg)
    pkg.depends.forEach(visit)
  }
  BUNDLE.forEach(visit)
  return [...seen.values()]
}

const exists = async(file: string): Promise<boolean> => {
  try {
    return (await fs.stat(file)).size > 0
  } catch {
    return false
  }
}

/** What is installed, and what a download would fetch and how large it is. */
export const planPackages = async(withSizes: boolean): Promise<PythonPlan> => {
  const { lock, version } = await runtimeDir()
  const cache = await cacheDir()
  const wanted = closure(lock)
  const missing: LockPackage[] = []
  for (const pkg of wanted) if (!(await exists(path.join(cache, pkg.file_name)))) missing.push(pkg)
  const sizes = await Promise.all(
    missing.map(async(pkg) => {
      if (!withSizes || !FILE_NAME.test(pkg.file_name)) return null
      try {
        const response = await net.fetch(`${PYODIDE_HOST}/v${version}/full/${pkg.file_name}`, { method: 'HEAD' })
        const length = Number(response.headers.get('content-length'))
        return response.ok && Number.isFinite(length) && length > 0 ? length : null
      } catch {
        return null
      }
    })
  )
  const known = sizes.every((size) => size !== null)
  return {
    installed: missing.length === 0,
    packages: missing.map((pkg, i) => ({ name: pkg.name, bytes: sizes[i] })),
    totalBytes: withSizes && known ? sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0) : null,
    host: new URL(PYODIDE_HOST).host
  }
}

/** Downloads what is missing. Each file is verified before it is kept. */
export const installPackages = async(): Promise<void> => {
  const { lock, version } = await runtimeDir()
  const cache = await cacheDir()
  await fs.mkdir(cache, { recursive: true })
  for (const pkg of closure(lock)) {
    const target = path.join(cache, pkg.file_name)
    if (await exists(target)) continue
    if (!FILE_NAME.test(pkg.file_name) || !/^[0-9a-f]{64}$/.test(pkg.sha256)) {
      throw new Error(`The lock file has an unexpected entry for ${pkg.name}.`)
    }
    const response = await net.fetch(`${PYODIDE_HOST}/v${version}/full/${pkg.file_name}`)
    if (!response.ok) throw new Error(`Could not download ${pkg.name} (HTTP ${response.status}).`)
    const body = Buffer.from(await response.arrayBuffer())
    if (createHash('sha256').update(body).digest('hex') !== pkg.sha256) {
      throw new Error(`${pkg.name} did not match its checksum, so it was not kept.`)
    }
    await fs.writeFile(`${target}.part`, body)
    await fs.rename(`${target}.part`, target)
  }
}

/** The file a `markdx-pyodide://runtime/<name>` request may read, if any. */
export const resolveRuntimeFile = async(name: string): Promise<string | undefined> => {
  if (!/^[A-Za-z0-9._+-]+$/.test(name)) return undefined
  const { dir, lock } = await runtimeDir()
  if (['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'].includes(name)) {
    return path.join(dir, name)
  }
  if (Object.values(lock.packages).some((pkg) => pkg.file_name === name)) {
    const file = path.join(await cacheDir(), name)
    return (await exists(file)) ? file : undefined
  }
  return undefined
}
