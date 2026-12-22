<template>
  <div class="nb-output">
    <pre
      v-if="output.type === 'stream'"
      :class="output.name"
    ><span class="sr-only">{{ output.name === 'stderr' ? t('markdx.notebook.stderr') : t('markdx.notebook.stdout') }} </span>{{ output.text }}</pre>
    <div
      v-else-if="output.type === 'error'"
      class="error"
      role="group"
      :aria-label="t('markdx.notebook.errorLabel')"
    >
      <pre>{{ output.name }}: {{ output.message }}</pre>
      <details v-if="output.traceback">
        <summary>{{ t('markdx.notebook.traceback') }}</summary>
        <pre>{{ output.traceback }}</pre>
      </details>
    </div>
    <iframe
      v-else-if="output.mime === 'text/html'"
      class="nb-frame"
      sandbox=""
      :title="t('markdx.notebook.htmlOutput', { number })"
      :srcdoc="htmlOutputFrame(output.data)"
    />
    <img
      v-else-if="picture"
      class="nb-image"
      :src="picture"
      :alt="t('markdx.notebook.imageOutput', { number })"
    >
    <pre v-else-if="output.mime === 'text/plain'">{{ output.data }}</pre>
    <p
      v-else-if="failed"
      class="error"
    >
      {{ t('markdx.notebook.cannotDraw') }}
    </p>
    <p v-else-if="!isVegaLite(output)">
      {{ t('markdx.notebook.unknownOutput', { type: output.mime }) }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import type { CellOutput } from '@/markdx/notebook/outputs'
import { htmlOutputFrame, imageSource, isVegaLite, vegaToImageSource } from '@/markdx/notebook/render'

const props = defineProps<{ output: CellOutput; number: number }>()
const { t } = useI18n()

const drawn = ref<string | undefined>()
const failed = ref(false)
watchEffect(() => {
  drawn.value = undefined
  failed.value = false
  const output = props.output
  if (output.type === 'display' && isVegaLite(output)) {
    vegaToImageSource(output.data).then(
      (source) => { drawn.value = source },
      () => { failed.value = true }
    )
  }
})
const picture = computed(() => imageSource(props.output) ?? drawn.value)
</script>

<style scoped>
.nb-output pre {
  margin: 0;
  padding: 6px 8px;
  overflow-x: auto;
  white-space: pre-wrap;
  font: 13px/1.45 var(--codeFontFamily, ui-monospace, Menlo, Consolas, monospace);
}
.nb-output .stderr,
.nb-output .error {
  color: var(--deleteColor, #b93418);
}
.nb-frame {
  width: 100%;
  height: 14em;
  border: 1px solid var(--editorColor20);
  border-radius: 4px;
  background: #fff;
  resize: vertical;
}
.nb-image {
  display: block;
  max-width: 100%;
  background: #fff;
  border-radius: 4px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
