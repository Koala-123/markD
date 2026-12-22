<template>
  <div
    class="editor-with-tabs"
    :style="{ 'max-width': `calc(100vw - ${effectiveSideBarWidth}px)` }"
  >
    <tabs v-show="showTabBar" />
    <format-toolbar v-show="!sourceCode" />
    <notebook-sections v-if="viewMode === 'notebook'" />
    <citation-status />
    <div
      class="container"
      :class="{ 'with-deck': viewMode === 'deck' || viewMode === 'notebook' }"
    >
      <notebook-pages v-if="viewMode === 'notebook'" />
      <editor
        :markdown="markdown"
        :cursor="cursor"
        :text-direction="textDirection"
        :platform="platform"
      />
      <source-code
        v-if="sourceCode"
        :markdown="markdown"
        :muya-index-cursor="muyaIndexCursor"
        :text-direction="textDirection"
      />
      <deck-pane v-if="viewMode === 'deck'" />
    </div>
    <tab-notifications />
  </div>
</template>

<script setup lang="ts">
import { useLayoutStore } from '@/store/layout'
import { storeToRefs } from 'pinia'
import Tabs from './tabs.vue'
import Editor from './editor.vue'
import SourceCode from './sourceCode.vue'
import TabNotifications from './notifications.vue'
import FormatToolbar from '../formatToolbar/index.vue'
import DeckPane from '../deckPane/index.vue'
import NotebookSections from '../notebookPane/sections.vue'
import NotebookPages from '../notebookPane/pages.vue'
import CitationStatus from '../citationStatus/index.vue'
import { useModeStore } from '@/store/markdxMode'

defineProps<{
  markdown: string
  // `cursor` originates as `IFileState.cursor` which is `unknown`
  // (see src/shared/types/files.ts); align here instead of forcing every
  // caller to widen.
  cursor: unknown
  muyaIndexCursor?: unknown
  sourceCode: boolean
  showTabBar: boolean
  textDirection: string
  platform: string
}>()

const { effectiveSideBarWidth } = storeToRefs(useLayoutStore())
const { mode: viewMode } = storeToRefs(useModeStore())
</script>

<style scoped>
.editor-with-tabs {
  position: relative;
  height: 100%;
  flex: 1;
  display: flex;
  flex-direction: column;

  overflow: hidden;
  background: var(--editorBgColor);
  & > .container {
    flex: 1;
    overflow: hidden;
  }
  /* Deck mode: the editor keeps the left, the slides take the right. Notebook
     mode: the page list takes the left, the editor the rest. */
  & > .container.with-deck {
    display: flex;
    & > .editor-wrapper {
      min-width: 0;
    }
  }
}
</style>
