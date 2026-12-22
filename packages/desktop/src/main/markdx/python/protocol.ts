import { app, protocol } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import { PYODIDE_SCHEME } from './schemes'
import { resolveRuntimeFile } from './packages'

const TYPES: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.whl': 'application/octet-stream'
}

/**
 * Serves Pyodide's runtime and downloaded packages to the Python worker, and
 * nothing else: a request is answered only if its name is on the short list of
 * runtime files or is a package file named in the lock file and already
 * downloaded. There is no path to read, so no way to ask for another file.
 */
export const registerPyodideProtocol = (): void => {
  const handler = async(request: Request): Promise<Response> => {
    const name = decodeURIComponent(new URL(request.url).pathname.replace(/^\//, ''))
    const file = await resolveRuntimeFile(name)
    if (!file) return new Response('Not found', { status: 404 })
    return new Response(new Uint8Array(await fs.readFile(file)), {
      headers: {
        'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        'access-control-allow-origin': '*',
        'cross-origin-resource-policy': 'cross-origin'
      }
    })
  }
  app.whenReady().then(() => protocol.handle(PYODIDE_SCHEME, handler))
}
