import { joinText, outputFromBundle, stripAnsi } from '../../../common/markdx/mime'
import type { KernelOutput } from '../../../shared/types/markdxJupyter'

export { stripAnsi }

// Turns what a Jupyter kernel sends on its iopub channel into what the
// notebook pane shows. Pure, so it is tested without a kernel.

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
        text: joinText(content.text)
      }
    case 'execute_result':
    case 'display_data':
    {
      const shown = outputFromBundle(content.data)
      return shown ? { type: 'display', ...shown } : undefined
    }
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
