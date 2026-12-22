<template>
  <section
    class="nb-pane"
    :aria-label="t('markdx.notebook.label')"
  >
    <div
      v-if="!trusted"
      class="nb-trust"
      role="group"
      :aria-label="t('markdx.notebook.trustLabel')"
    >
      <p>{{ t('markdx.notebook.untrusted') }}</p>
      <button
        type="button"
        :disabled="cells.length === 0"
        @click="trustAndRun"
      >
        {{ t('markdx.notebook.trustAndRun') }}
      </button>
    </div>
    <div
      v-if="consent"
      class="nb-trust nb-consent"
      role="alertdialog"
      aria-labelledby="nb-consent-title"
      aria-describedby="nb-consent-text"
    >
      <h3 id="nb-consent-title">
        {{ t('markdx.notebook.consentTitle') }}
      </h3>
      <p id="nb-consent-text">
        {{ consentText }}
      </p>
      <button
        ref="downloadButton"
        type="button"
        @click="answerConsent(true)"
      >
        {{ t('markdx.notebook.download') }}
      </button>
      <button
        type="button"
        @click="answerConsent(false)"
      >
        {{ t('markdx.notebook.cancel') }}
      </button>
    </div>
    <div
      class="nb-toolbar"
      role="group"
      :aria-label="t('markdx.notebook.toolbar')"
    >
      <button
        type="button"
        :disabled="!trusted || cells.length === 0 || running !== null"
        @click="runAll"
      >
        {{ t('markdx.notebook.runAll') }}
      </button>
      <button
        type="button"
        :disabled="running === null"
        @click="interrupt"
      >
        {{ t('markdx.notebook.interrupt') }}
      </button>
      <button
        type="button"
        :disabled="!trusted"
        @click="restart"
      >
        {{ t('markdx.notebook.restart') }}
      </button>
      <button
        type="button"
        :disabled="running !== null"
        @click="clearOutputs"
      >
        {{ t('markdx.notebook.clear') }}
      </button>
      <button
        type="button"
        @click="exportIpynb"
      >
        {{ t('markdx.notebook.exportIpynb') }}
      </button>
      <button
        v-if="trusted"
        type="button"
        @click="untrust"
      >
        {{ t('markdx.notebook.untrust') }}
      </button>
    </div>
    <p
      v-if="cells.length === 0"
      class="nb-empty"
    >
      {{ t('markdx.notebook.noCells') }}
    </p>
    <ol class="nb-cells">
      <li
        v-for="view in views"
        :key="view.cell.index"
      >
        <section
          class="nb-cell"
          :aria-label="t('markdx.notebook.cellLabel', { number: view.cell.index + 1, language: view.cell.language || t('markdx.notebook.untagged') })"
        >
          <header>
            <h3>{{ t('markdx.notebook.cellTitle', { number: view.cell.index + 1 }) }} <span class="nb-lang">{{ view.cell.language }}{{ view.cell.kernel ? ` · ${view.cell.kernel.name ?? t('markdx.notebook.kernel')}` : '' }}</span></h3>
            <span class="nb-status">{{ statusOf(view) }}</span>
            <button
              type="button"
              :disabled="!trusted || running !== null"
              :aria-label="t('markdx.notebook.runCell', { number: view.cell.index + 1 })"
              @click="runCell(view.cell.index)"
            >
              {{ t('markdx.notebook.run') }}
            </button>
          </header>
          <pre class="nb-code"><code>{{ view.cell.code }}</code></pre>
          <div
            v-if="view.outputs.length"
            class="nb-outputs"
            role="group"
            :aria-label="t('markdx.notebook.outputLabel', { number: view.cell.index + 1 })"
          >
            <nb-output
              v-for="(output, i) in view.outputs"
              :key="i"
              :output="output"
              :number="view.cell.index + 1"
            />
          </div>
        </section>
      </li>
    </ol>
    <span
      class="nb-live"
      role="status"
    >{{ announcement }}</span>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PythonPlan } from '@shared/types/markdxPython'
import { useI18n } from 'vue-i18n'
import { useEditorStore } from '@/store/editor'
import bus from '@/bus'
import NbOutput from './output.vue'
import { parseCells } from '@/markdx/notebook/cells'
import {
  hashSource,
  matchOutputs,
  parseOutputsFile,
  toOutputsFile,
  type CellOutput,
  type CellView,
  type OutputsFile
} from '@/markdx/notebook/outputs'
import { toIpynb } from '@/markdx/notebook/ipynb'
import { createRunner, NotTrustedError } from '@/markdx/notebook/runner'
import { createRuntimeFor, PYTHON_LANGUAGES } from '@/markdx/notebook/runtimes'

const { t } = useI18n()
const editorStore = useEditorStore()

const makeRunner = () =>
  createRunner(
    () => trusted.value,
    (target) =>
      createRuntimeFor(target, {
        documentPath: editorStore.currentFile?.pathname ?? '',
        interruptedMessage: t('markdx.notebook.interruptedMessage')
      })
  )

const cells = computed(() => parseCells(editorStore.currentFile?.markdown ?? ''))
const views = ref<CellView[]>([])
// What an imported notebook said about itself, carried through every save.
let notebookInfo: OutputsFile['notebook']
const running = ref<number | null>(null)
const trusted = ref(false)
const announcement = ref('')

const pathname = (): string => editorStore.currentFile?.pathname ?? ''
// A file that has never been saved has no path to remember trust against, so
// its trust lasts as long as this window.
const unsavedTrust = new Set<string>()
let runner = makeRunner()

const say = async (message: string): Promise<void> => {
  announcement.value = ''
  await nextTick()
  announcement.value = message
}

const invoke = window.electron.ipcRenderer.invoke.bind(window.electron.ipcRenderer)

// Everything that belongs to one document is loaded again when the tab changes.
let loadToken = 0
const load = async (): Promise<void> => {
  const token = ++loadToken
  runner.dispose()
  runner = makeRunner()
  running.value = null
  trusted.value = false
  const id = editorStore.currentFile?.id ?? ''
  const where = pathname()
  views.value = matchOutputs(cells.value, parseOutputsFile(null))
  if (!where) {
    trusted.value = unsavedTrust.has(id)
    return
  }
  const [isTrusted, stored] = await Promise.all([
    invoke('mt::markdx-trust-get', where),
    invoke('mt::markdx-notebook-read', where).catch(() => null)
  ])
  if (token !== loadToken) return
  trusted.value = isTrusted
  const file = parseOutputsFile(stored)
  notebookInfo = file.notebook
  views.value = matchOutputs(cells.value, file)
}
watch(() => editorStore.currentFile?.id, load, { immediate: true })

// Typing changes the cells; each keeps its outputs while its code is the same,
// or is marked outdated while it is not.
watch(cells, (next) => {
  views.value = matchOutputs(next, toOutputsFile(views.value, notebookInfo))
})

const persist = async (): Promise<void> => {
  const where = pathname()
  if (!where) return
  try {
    await invoke('mt::markdx-notebook-write', where, JSON.stringify(toOutputsFile(views.value, notebookInfo)))
  } catch (error) {
    await say(t('markdx.notebook.saveFailed', { message: (error as Error).message }))
  }
}

const patchView = (index: number, patch: Partial<CellView>): void => {
  views.value = views.value.map((view, i) => (i === index ? { ...view, ...patch } : view))
}

// Python's data packages are not in the installer. The first cell that needs
// them asks once, says where they come from and how large they are, and only
// then downloads. After that Python works offline.
const consent = ref<PythonPlan | null>(null)
const downloadButton = ref<HTMLButtonElement | null>(null)
let consentResolve: ((agreed: boolean) => void) | undefined
let pythonReady = false

const megabytes = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1048576))} MB`
const consentText = computed(() => {
  const plan = consent.value
  if (!plan) return ''
  return t('markdx.notebook.consentText', {
    packages: plan.packages.map((pkg) => pkg.name).join(', '),
    size: plan.totalBytes ? megabytes(plan.totalBytes) : t('markdx.notebook.sizeUnknown'),
    host: plan.host
  })
})
const answerConsent = (agreed: boolean): void => {
  consent.value = null
  consentResolve?.(agreed)
  consentResolve = undefined
}

const NEEDS_PACKAGES = /^\s*(?:import|from)\s+(?:numpy|pandas|matplotlib)\b/m
const ensurePythonPackages = async (): Promise<boolean> => {
  if (pythonReady) return true
  const plan = await invoke('mt::markdx-python-plan')
  if (plan.installed) {
    pythonReady = true
    return true
  }
  consent.value = plan
  await nextTick()
  downloadButton.value?.focus()
  const agreed = await new Promise<boolean>((resolve) => { consentResolve = resolve })
  if (!agreed) return false
  await say(t('markdx.notebook.downloading'))
  try {
    await invoke('mt::markdx-python-install')
  } catch (error) {
    await say(t('markdx.notebook.downloadFailed', { message: (error as Error).message }))
    return false
  }
  pythonReady = true
  return true
}

const runCell = async (index: number): Promise<boolean> => {
  const view = views.value[index]
  if (!view || running.value !== null) return false
  running.value = index
  const outputs: CellOutput[] = []
  patchView(index, { outputs: [], stale: false })
  let ok = false
  try {
    // Only an agreed, trusted run may reach for the network; an untrusted one
    // falls through to the runner, which refuses.
    if (
      trusted.value &&
      !view.cell.kernel &&
      PYTHON_LANGUAGES.includes(view.cell.language) &&
      NEEDS_PACKAGES.test(view.cell.code) &&
      !(await ensurePythonPackages())
    ) {
      running.value = null
      patchView(index, {
        outputs: [{ type: 'error', name: 'NotRun', message: t('markdx.notebook.packagesDeclined') }]
      })
      return false
    }
    const result = await runner.run(view.cell, view.cell.code, (output) => {
      outputs.push(output)
      patchView(index, { outputs: [...outputs] })
    })
    ok = result.ok
  } catch (error) {
    running.value = null
    if (error instanceof NotTrustedError) {
      patchView(index, { outputs: view.outputs, stale: view.stale })
      await say(t('markdx.notebook.notTrusted'))
      return false
    }
    throw error
  }
  patchView(index, {
    outputs: [...outputs],
    ranAt: new Date().toISOString(),
    stale: false,
    sourceHash: hashSource(view.cell.code, view.cell.language)
  })
  running.value = null
  await persist()
  await say(t(ok ? 'markdx.notebook.cellDone' : 'markdx.notebook.cellFailed', { number: index + 1 }))
  return ok
}

const exportIpynb = async (): Promise<void> => {
  const file = editorStore.currentFile
  const text = toIpynb(file?.markdown ?? '', views.value, notebookInfo?.metadata)
  try {
    const result = await invoke('mt::markdx-ipynb-save', file?.filename ?? 'notebook.md', text)
    if (result.status === 'saved') await say(t('markdx.notebook.exported', { path: result.path }))
  } catch (error) {
    await say(t('markdx.notebook.exportFailed', { message: (error as Error).message }))
  }
}

const runAll = async (): Promise<void> => {
  for (let i = 0; i < views.value.length; i++) {
    if (!(await runCell(i))) return
  }
}

const setTrust = async (value: boolean): Promise<void> => {
  const where = pathname()
  const id = editorStore.currentFile?.id ?? ''
  if (where) await invoke('mt::markdx-trust-set', where, value)
  else if (value) unsavedTrust.add(id)
  else unsavedTrust.delete(id)
  trusted.value = value
}
const trustAndRun = async (): Promise<void> => {
  await setTrust(true)
  await runAll()
}
const untrust = async (): Promise<void> => {
  runner.dispose()
  await setTrust(false)
  await say(t('markdx.notebook.untrusted'))
}

const interrupt = (): void => {
  if (running.value === null) return
  if (consent.value) answerConsent(false)
  runner.interrupt()
}
const restart = async (): Promise<void> => {
  runner.restart()
  await say(t('markdx.notebook.restarted'))
}
const clearOutputs = async (): Promise<void> => {
  views.value = views.value.map((view) => ({ ...view, outputs: [], ranAt: '', stale: false }))
  await persist()
  await say(t('markdx.notebook.cleared'))
}

const statusOf = (view: CellView): string => {
  if (running.value === view.cell.index) return t('markdx.notebook.running')
  if (view.stale) return t('markdx.notebook.outdated')
  if (view.ranAt) return t('markdx.notebook.ranAt', { time: new Date(view.ranAt).toLocaleTimeString() })
  return t('markdx.notebook.notRun')
}

const commands: Array<[string, () => void]> = [
  ['markdx:notebook-run-all', runAll],
  ['markdx:notebook-interrupt', interrupt],
  ['markdx:notebook-restart', restart],
  ['markdx:notebook-clear', clearOutputs],
  ['markdx:notebook-trust', trustAndRun],
  ['markdx:notebook-untrust', untrust],
  ['markdx:notebook-export-ipynb', exportIpynb]
]
onMounted(() => commands.forEach(([event, handler]) => bus.on(event, handler)))
onBeforeUnmount(() => {
  commands.forEach(([event, handler]) => bus.off(event, handler))
  runner.dispose()
})
</script>

<style scoped>
.nb-pane {
  flex: 0 0 46%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  overflow-y: auto;
  border-left: 1px solid var(--editorColor10);
  background: var(--editorBgColor);
  color: var(--editorColor);
  font-size: 13px;
}
.nb-trust {
  padding: 8px 12px;
  border: 1px solid var(--editorColor40);
  border-radius: 6px;
}
.nb-trust p {
  margin: 0 0 8px;
}
.nb-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.nb-pane button {
  font: inherit;
  color: var(--editorBgColor);
  background: var(--editorColor);
  border: 0;
  border-radius: 4px;
  padding: 3px 10px;
  cursor: pointer;
}
.nb-pane button:disabled {
  opacity: 0.5;
  cursor: default;
}
.nb-pane button:focus-visible {
  outline: 2px solid var(--editorColor);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--editorBgColor);
}
.nb-cells {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.nb-cell {
  border: 1px solid var(--editorColor20);
  border-radius: 6px;
  overflow: hidden;
}
.nb-cell header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  background: var(--editorColor10);
}
.nb-cell h3 {
  margin: 0;
  font-size: 13px;
  flex: 1;
}
.nb-lang {
  font-weight: 400;
  opacity: 0.8;
}
.nb-code {
  margin: 0;
  padding: 6px 8px;
  overflow-x: auto;
  font: 13px/1.45 var(--codeFontFamily, ui-monospace, Menlo, Consolas, monospace);
}
.nb-outputs {
  border-top: 1px solid var(--editorColor20);
}
.nb-empty {
  margin: 0;
}
.nb-live {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
