import type { CellOutput } from './outputs'

export class NotTrustedError extends Error {
  constructor() {
    super('This document is not trusted, so its code was not run.')
    this.name = 'NotTrustedError'
  }
}

/** A place code can run. One per language family; created on first use. */
export interface Runtime {
  /** Runs `code`, reporting each output as it appears. Resolves when it ends. */
  run: (code: string, emit: (output: CellOutput) => void) => Promise<{ ok: boolean }>
  /** Stops the running code. State kept in the runtime may be lost. */
  interrupt: () => void
  /** Throws away all state. */
  restart: () => void
  dispose: () => void
}

export type RuntimeFactory = (language: string) => Runtime | undefined

/**
 * The only door through which a cell's code reaches a runtime. Trust is asked
 * here, at the last step, not left to the buttons: a command, a test or a bug
 * in the pane that calls `run` on an untrusted document still runs nothing, and
 * no runtime (no worker, no process) is even created.
 */
export const createRunner = (isTrusted: () => boolean, factory: RuntimeFactory) => {
  const runtimes = new Map<string, Runtime>()

  const runtimeFor = (language: string): Runtime | undefined => {
    let runtime = runtimes.get(language)
    if (!runtime) {
      runtime = factory(language)
      if (runtime) runtimes.set(language, runtime)
    }
    return runtime
  }

  return {
    async run(language: string, code: string, emit: (output: CellOutput) => void): Promise<{ ok: boolean }> {
      if (!isTrusted()) throw new NotTrustedError()
      const runtime = runtimeFor(language)
      if (!runtime) {
        emit({ type: 'error', name: 'NoRuntime', message: `There is no way to run "${language || 'untagged'}" cells.` })
        return { ok: false }
      }
      return runtime.run(code, emit)
    },
    interrupt: () => runtimes.forEach((runtime) => runtime.interrupt()),
    restart: () => runtimes.forEach((runtime) => runtime.restart()),
    dispose: () => {
      runtimes.forEach((runtime) => runtime.dispose())
      runtimes.clear()
    }
  }
}
