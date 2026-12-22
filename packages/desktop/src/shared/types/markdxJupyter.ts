export interface KernelSpec {
  name: string
  displayName: string
  language: string
}

export type JupyterSpecs =
  | { status: 'ok'; specs: KernelSpec[] }
  | { status: 'unavailable'; reason: string }

/** The same shapes the notebook pane shows, whichever runtime made them. */
export type KernelOutput =
  | { type: 'stream'; name: 'stdout' | 'stderr'; text: string }
  | { type: 'display'; mime: string; data: string }
  | { type: 'error'; name: string; message: string; traceback?: string }
