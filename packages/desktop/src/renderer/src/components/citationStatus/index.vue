<template>
  <div
    class="citation-status"
    role="status"
    aria-live="polite"
  >
    <p
      v-if="shown"
      :class="{ problem: citations.said?.problem }"
    >
      {{ text }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCitationsStore } from '@/store/markdxCitations'

const { t } = useI18n()
const citations = useCitationsStore()

// Long enough to read a sentence with the Zotero setup steps in it.
const SHOW_MS = 15_000

const shown = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => citations.said,
  (said) => {
    clearTimeout(timer)
    shown.value = !!said
    if (said) timer = setTimeout(() => (shown.value = false), SHOW_MS)
  }
)

const text = computed(() => {
  const said = citations.said
  if (!said) return ''
  const tried = said.params?.tried
  return t(said.key, said.params ?? {}) + (tried ? ` (${t('markdx.citations.tried')}: ${tried})` : '')
})
</script>

<style scoped>
.citation-status {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 50;
  max-width: min(480px, calc(100% - 32px));
  pointer-events: none;
}
.citation-status p {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid var(--editorColor30);
  border-radius: 6px;
  background: var(--editorBgColor);
  color: var(--editorColor);
  font-size: 13px;
  line-height: 1.4;
  pointer-events: auto;
}
.citation-status p.problem {
  border-color: var(--highlightThemeColor);
}
</style>
