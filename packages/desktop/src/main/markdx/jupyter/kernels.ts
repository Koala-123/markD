import { randomUUID } from 'crypto'
import path from 'path'
import type { JupyterSpecs, KernelOutput, KernelSpec } from '../../../shared/types/markdxJupyter'
import { outputFromMessage, type IopubMessage } from './messages'
import { authHeaders, findJupyter, serverFor, type JupyterServer } from './server'

const api = (server: JupyterServer, route: string): string => `http://127.0.0.1:${server.port}/api${route}`

const request = async(server: JupyterServer, route: string, init: RequestInit = {}): Promise<unknown> => {
  const response = await fetch(api(server, route), {
    ...init,
    headers: { ...authHeaders(server), 'content-type': 'application/json' }
  })
  if (!response.ok) throw new Error(`Jupyter answered ${response.status} to ${init.method ?? 'GET'} ${route}.`)
  return response.status === 204 ? undefined : response.json()
}

export const listKernelSpecs = async(documentPath: string): Promise<JupyterSpecs> => {
  if (!(await findJupyter())) {
    return { status: 'unavailable', reason: 'Jupyter was not found on this computer.' }
  }
  try {
    const server = await serverFor(path.dirname(documentPath))
    const body = (await request(server, '/kernelspecs')) as {
      kernelspecs?: Record<string, { spec?: { display_name?: string; language?: string } }>
    }
    const specs: KernelSpec[] = Object.entries(body.kernelspecs ?? {}).map(([name, entry]) => ({
      name,
      displayName: entry.spec?.display_name ?? name,
      language: (entry.spec?.language ?? '').toLowerCase()
    }))
    return { status: 'ok', specs }
  } catch (error) {
    return { status: 'unavailable', reason: (error as Error).message }
  }
}

interface Live {
  server: JupyterServer
  kernelId: string
}

// One kernel per document and kernel name, kept for the life of the app so
// variables carry from cell to cell, as in any notebook.
const kernels = new Map<string, Live>()
const keyOf = (documentPath: string, kernel: string): string => `${documentPath}\u0000${kernel}`

/** The kernel to use: the one named, else the first for the cell's language. */
export const chooseKernel = (specs: KernelSpec[], named: string | null, language: string): string | undefined => {
  if (named) return specs.find((spec) => spec.name === named)?.name
  const aliases: Record<string, string> = { py: 'python', python3: 'python', js: 'javascript', ts: 'typescript' }
  const wanted = aliases[language] ?? language
  return (specs.find((spec) => spec.language === wanted) ?? specs.find((spec) => spec.name === wanted))?.name
}

const liveKernel = async(documentPath: string, kernel: string): Promise<Live> => {
  const key = keyOf(documentPath, kernel)
  const found = kernels.get(key)
  if (found) return found
  const server = await serverFor(path.dirname(documentPath))
  const started = (await request(server, '/kernels', {
    method: 'POST',
    body: JSON.stringify({ name: kernel })
  })) as { id: string }
  const live = { server, kernelId: started.id }
  kernels.set(key, live)
  return live
}

export interface RunTarget {
  documentPath: string
  /** A kernel's name, or null for the default one for `language`. */
  kernel: string | null
  language: string
}

/** Runs code in a kernel and reports outputs as they arrive. */
export const runInKernel = async(
  target: RunTarget,
  code: string,
  emit: (output: KernelOutput) => void
): Promise<{ ok: boolean }> => {
  const specs = await listKernelSpecs(target.documentPath)
  if (specs.status !== 'ok') {
    emit({ type: 'error', name: 'NoKernel', message: specs.reason })
    return { ok: false }
  }
  const kernel = chooseKernel(specs.specs, target.kernel, target.language)
  if (!kernel) {
    emit({
      type: 'error',
      name: 'NoKernel',
      message: target.kernel
        ? `There is no kernel named "${target.kernel}". Available: ${specs.specs.map((spec) => spec.name).join(', ') || 'none'}.`
        : `No installed kernel runs "${target.language || 'untagged'}" code.`
    })
    return { ok: false }
  }
  const live = await liveKernel(target.documentPath, kernel).catch((error: Error) => {
    emit({ type: 'error', name: 'KernelStartError', message: error.message })
    return undefined
  })
  if (!live) return { ok: false }
  return new Promise((resolve) => {
    const socket = new WebSocket(
      `ws://127.0.0.1:${live.server.port}/api/kernels/${live.kernelId}/channels?token=${live.server.token}`
    )
    const messageId = randomUUID()
    let ok = true
    let idle = false
    let replied = false
    const finish = (): void => {
      if (idle && replied) {
        socket.close()
        resolve({ ok })
      }
    }
    socket.addEventListener('open', () => {
      socket.send(
        JSON.stringify({
          header: { msg_id: messageId, username: 'markdx', session: randomUUID(), msg_type: 'execute_request', version: '5.3', date: new Date().toISOString() },
          parent_header: {},
          metadata: {},
          content: { code, silent: false, store_history: true, user_expressions: {}, allow_stdin: false, stop_on_error: true },
          buffers: [],
          channel: 'shell'
        })
      )
    })
    socket.addEventListener('message', (event) => {
      let message: IopubMessage & { parent_header?: { msg_id?: string }; msg_type?: string; channel?: string }
      try {
        message = JSON.parse(String(event.data))
      } catch {
        return
      }
      if (message.parent_header?.msg_id !== messageId) return
      const type = message.header?.msg_type
      if (type === 'status') {
        if ((message.content as { execution_state?: string } | undefined)?.execution_state === 'idle') idle = true
      } else if (type === 'execute_reply') {
        replied = true
        if ((message.content as { status?: string } | undefined)?.status !== 'ok') ok = false
      } else {
        const output = outputFromMessage(message)
        if (output) {
          emit(output)
          if (output.type === 'error') ok = false
        }
      }
      finish()
    })
    const fail = (reason: string): void => {
      emit({ type: 'error', name: 'KernelConnection', message: reason })
      resolve({ ok: false })
    }
    socket.addEventListener('error', () => fail('The connection to the kernel failed.'))
    socket.addEventListener('close', () => {
      if (!(idle && replied)) fail('The kernel stopped before it finished.')
    })
  })
}

const eachLive = (documentPath: string): Live[] =>
  [...kernels.entries()].filter(([key]) => key.startsWith(`${documentPath}\u0000`)).map(([, live]) => live)

export const interruptKernels = async(documentPath: string): Promise<void> => {
  await Promise.all(eachLive(documentPath).map((live) => request(live.server, `/kernels/${live.kernelId}/interrupt`, { method: 'POST' })))
}

export const restartKernels = async(documentPath: string): Promise<void> => {
  await Promise.all(eachLive(documentPath).map((live) => request(live.server, `/kernels/${live.kernelId}/restart`, { method: 'POST' })))
}

export const forgetKernels = (): void => kernels.clear()
