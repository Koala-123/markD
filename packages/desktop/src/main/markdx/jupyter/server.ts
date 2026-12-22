import { spawn, type ChildProcess } from 'child_process'
import { randomBytes } from 'crypto'
import fs from 'fs/promises'
import net from 'net'
import os from 'os'
import path from 'path'

// A Jupyter server the app starts for itself, for documents whose cells ask for
// a real kernel. It listens on 127.0.0.1 only, on a free port, behind a random
// token that exists only in this process's memory and in the server's command
// line. Everything talks to it from the main process; the renderer never sees
// the token.

export interface JupyterServer {
  directory: string
  port: number
  token: string
  child: ChildProcess
}

const servers = new Map<string, Promise<JupyterServer>>()

const isFile = async(file: string): Promise<boolean> => {
  try {
    return (await fs.stat(file)).isFile()
  } catch {
    return false
  }
}

/**
 * Finds `jupyter`. An app started from the Dock or a menu does not get the
 * shell's PATH, so the usual places are tried as well. `MARKDX_JUPYTER` names
 * the executable explicitly and wins.
 */
export const findJupyter = async(): Promise<string | undefined> => {
  const override = process.env.MARKDX_JUPYTER
  if (override) return (await isFile(override)) ? override : undefined
  const names = process.platform === 'win32' ? ['jupyter.exe', 'jupyter.cmd'] : ['jupyter']
  const home = os.homedir()
  const folders = [
    ...(process.env.PATH ?? '').split(path.delimiter),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(home, '.local', 'bin'),
    path.join(home, 'miniconda3', 'bin'),
    path.join(home, 'anaconda3', 'bin'),
    path.join(home, 'mambaforge', 'bin')
  ].filter(Boolean)
  for (const folder of folders) {
    for (const name of names) {
      const candidate = path.join(folder, name)
      if (await isFile(candidate)) return candidate
    }
  }
  return undefined
}

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = net.createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo
      probe.close(() => resolve(port))
    })
  })

export const authHeaders = (server: JupyterServer): Record<string, string> => ({
  Authorization: `token ${server.token}`
})

const waitUntilUp = async(server: JupyterServer, log: () => string): Promise<void> => {
  const deadline = Date.now() + 40_000
  while (Date.now() < deadline) {
    if (server.child.exitCode !== null) {
      throw new Error(`Jupyter stopped while starting.\n${log().trim().split('\n').slice(-6).join('\n')}`)
    }
    try {
      const response = await fetch(`http://127.0.0.1:${server.port}/api/status`, { headers: authHeaders(server) })
      if (response.ok) return
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('Jupyter did not start in time.')
}

const start = async(directory: string): Promise<JupyterServer> => {
  const jupyter = await findJupyter()
  if (!jupyter) {
    throw new Error('Jupyter was not found. Install it (for example `pip install jupyter_server ipykernel`) or set MARKDX_JUPYTER.')
  }
  const port = await freePort()
  const token = randomBytes(32).toString('hex')
  const child = spawn(
    jupyter,
    [
      'server',
      '--no-browser',
      '--ServerApp.ip=127.0.0.1',
      `--ServerApp.port=${port}`,
      '--ServerApp.port_retries=0',
      `--ServerApp.token=${token}`,
      '--ServerApp.password=',
      `--ServerApp.root_dir=${directory}`,
      '--ServerApp.allow_remote_access=False'
    ],
    { cwd: directory, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  )
  let output = ''
  const collect = (chunk: Buffer): void => {
    output = (output + chunk.toString()).slice(-4000)
  }
  child.stdout?.on('data', collect)
  child.stderr?.on('data', collect)
  child.once('error', (error) => {
    output += `\n${error.message}`
  })
  const server: JupyterServer = { directory, port, token, child }
  try {
    await waitUntilUp(server, () => output)
  } catch (error) {
    child.kill()
    throw error
  }
  child.once('exit', () => servers.delete(directory))
  return server
}

/** The server whose files are in `directory`, started on first use. */
export const serverFor = (directory: string): Promise<JupyterServer> => {
  let existing = servers.get(directory)
  if (!existing) {
    existing = start(directory)
    servers.set(directory, existing)
    existing.catch(() => servers.delete(directory))
  }
  return existing
}

export const stopAllServers = (): void => {
  for (const pending of servers.values()) pending.then((server) => server.child.kill(), () => undefined)
  servers.clear()
}
