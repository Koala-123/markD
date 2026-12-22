import type { KernelOutput } from '../../../shared/types/markdxJupyter'

// Turns what a Jupyter kernel sends on its iopub channel into what the
// notebook pane shows. Pure, so it is tested without a kernel.

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g')
export const stripAnsi = (text: string): string => text.replace(ANSI, '')

// A notebook shows one representation of a result: the richest it can draw.
const PREFERRED: Array<{ mime: string; json?: boolean }> = [
  { mime: 'application/vnd.vegalite.v5+json', json: true },
  { mime: 'text/html' },
  { mime: 'image/svg+xml' },
  { mime: 'image/png' },
  { mime: 'text/plain' }
]

const asText = (value: unknown): string => (Array.isArray(value) ? value.join('') : String(value))

const fromBundle = (data: unknown): KernelOutput | undefined => {
  if (typeof data !== 'object' || data === null) return undefined
  const bundle = data as Record<string, unknown>
  for (const { mime, json } of PREFERRED) {
    if (!(mime in bundle)) continue
    const value = bundle[mime]
    return { type: 'display', mime, data: json ? JSON.stringify(value) : asText(value) }
  }
  return undefined
}

export interface IopubMessage {
  header?: { msg_type?: string }
  content?: Record<string, unknown>
}

/** One output for an iopub message, or undefined when it carries none. */
export const outputFromMessage = (message: IopubMessage): KernelOutput | undefined => {
  const content = message.content ?? {}
  switch (message.header?.msg_type) {
    case 'stream':
      return {
        type: 'stream',
        name: content.name === 'stderr' ? 'stderr' : 'stdout',
        text: asText(content.text)
      }
    case 'execute_result':
    case 'display_data':
      return fromBundle(content.data)
    case 'error':
      return {
        type: 'error',
        name: String(content.ename ?? 'Error'),
        message: stripAnsi(String(content.evalue ?? '')),
        traceback: Array.isArray(content.traceback) ? stripAnsi(content.traceback.join('\n')) : undefined
      }
    default:
      return undefined
  }
}
