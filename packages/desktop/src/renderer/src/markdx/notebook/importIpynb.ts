import notice from '@/services/notification'
import { fromIpynb } from './ipynb'

/**
 * Picks a .ipynb file, writes it as Markdown (with its outputs kept beside it)
 * next to the original, and opens the result. The original is never changed.
 */
export const importIpynb = async(): Promise<void> => {
  const ipc = window.electron.ipcRenderer
  try {
    const picked = await ipc.invoke('mt::markdx-ipynb-open')
    if (picked.status === 'canceled') return
    const { markdown, outputs } = fromIpynb(picked.text)
    const written = await ipc.invoke('mt::markdx-ipynb-write-import', picked.path, markdown, JSON.stringify(outputs))
    ipc.send('mt::open-file', written, {})
  } catch (error) {
    notice.notify({ title: 'Notebook', type: 'error', message: (error as Error).message })
  }
}
