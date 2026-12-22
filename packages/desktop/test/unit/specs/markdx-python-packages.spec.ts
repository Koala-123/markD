import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createHash } from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'markdx-pkg-'))
const fetchMock = vi.fn()

vi.mock('electron', () => ({
  app: { getPath: () => userData },
  net: { fetch: (...args: unknown[]) => fetchMock(...args) }
}))

const { installPackages, planPackages, resolveRuntimeFile, runtimeDir } = await import('../../../src/main/markdx/python/packages')

afterAll(() => fs.rmSync(userData, { recursive: true, force: true }))

describe('Python packages', () => {
  let numpyWheel = ''
  beforeAll(async() => {
    const { lock } = await runtimeDir()
    numpyWheel = lock.packages.numpy.file_name
  })

  it('plans a download of numpy, pandas and matplotlib with what they need, and nothing is installed yet', async() => {
    const plan = await planPackages(false)
    const names = plan.packages.map((p) => p.name)
    expect(plan.installed).toBe(false)
    expect(names).toEqual(expect.arrayContaining(['numpy', 'pandas', 'matplotlib']))
    expect(plan.host).toBe('cdn.jsdelivr.net')
    expect(plan.totalBytes).toBeNull()
  })

  it('serves only files of the runtime, and a wheel only once it has been downloaded', async() => {
    expect(await resolveRuntimeFile('pyodide.asm.wasm')).toMatch(/pyodide\.asm\.wasm$/)
    expect(await resolveRuntimeFile('../package.json')).toBeUndefined()
    expect(await resolveRuntimeFile('package.json')).toBeUndefined()
    expect(await resolveRuntimeFile('evil.whl')).toBeUndefined()
    expect(await resolveRuntimeFile(numpyWheel)).toBeUndefined()
  })

  it('keeps nothing from a download whose checksum does not match the shipped lock file', async() => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, arrayBuffer: async() => Buffer.from('not the wheel') })
    await expect(installPackages()).rejects.toThrow('checksum')
    expect(await resolveRuntimeFile(numpyWheel)).toBeUndefined()
    const leftovers = fs.readdirSync(path.join(userData, 'markdx-pyodide', (await runtimeDir()).version))
    expect(leftovers).toEqual([])
  })

  it('does not trust a HTTP error either', async() => {
    fetchMock.mockResolvedValue({ ok: false, status: 503 })
    await expect(installPackages()).rejects.toThrow('503')
  })

  it('uses a file that matches, and then reports everything as installed', async() => {
    const { lock, version } = await runtimeDir()
    // A lock that matches the bytes we serve: the check is on the real hash.
    const body = Buffer.from('pretend wheel')
    const sha = createHash('sha256').update(body).digest('hex')
    for (const pkg of Object.values(lock.packages)) pkg.sha256 = sha
    fetchMock.mockImplementation(async() => ({ ok: true, status: 200, arrayBuffer: async() => body }))
    await installPackages()
    expect(fs.readFileSync(path.join(userData, 'markdx-pyodide', version, numpyWheel))).toEqual(body)
    expect(await resolveRuntimeFile(numpyWheel)).toMatch(new RegExp(`${numpyWheel.replace(/[.+]/g, '\\$&')}$`))
    expect((await planPackages(false)).installed).toBe(true)
  })
})
