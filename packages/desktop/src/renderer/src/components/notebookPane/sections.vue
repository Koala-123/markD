<template>
  <div
    v-if="store.tree"
    class="nb-bar"
  >
    <div
      ref="tablist"
      class="nb-tabs"
      role="tablist"
      :aria-label="t('markdx.notebook.sections')"
      @keydown="onTabKey"
    >
      <button
        v-for="item in store.tree.sections"
        :id="tabId(item.name)"
        :key="item.name"
        type="button"
        role="tab"
        class="nb-tab"
        :aria-selected="item.name === store.section?.name"
        aria-controls="nb-pages"
        :tabindex="item.name === store.section?.name ? 0 : -1"
        @click="store.select(item.name)"
      >
        {{ item.name || t('markdx.notebook.loose') }}
      </button>
    </div>
    <div
      class="nb-actions"
      role="toolbar"
      :aria-label="t('markdx.notebook.sectionActions')"
    >
      <button
        type="button"
        @click="store.addSection()"
      >
        {{ t('markdx.notebook.newSection') }}
      </button>
      <button
        type="button"
        :disabled="!real"
        @click="mode = 'rename'"
      >
        {{ t('markdx.notebook.rename') }}
      </button>
      <button
        type="button"
        :disabled="!real"
        @click="move(-1)"
      >
        {{ t('markdx.notebook.moveSectionEarlier') }}
      </button>
      <button
        type="button"
        :disabled="!real"
        @click="move(1)"
      >
        {{ t('markdx.notebook.moveSectionLater') }}
      </button>
      <button
        type="button"
        :disabled="!real"
        @click="mode = 'remove'"
      >
        {{ t('markdx.notebook.delete') }}
      </button>
    </div>
    <name-form
      v-if="mode === 'rename' && real"
      :label="t('markdx.notebook.renameSection', { name: store.section?.name })"
      :initial="store.section?.name ?? ''"
      @submit="rename"
      @cancel="finish"
    />
    <div
      v-if="mode === 'remove' && real"
      class="nb-confirm"
      role="alertdialog"
      aria-labelledby="nb-remove-section"
      @keydown.esc.stop.prevent="finish"
    >
      <p id="nb-remove-section">
        {{ t('markdx.notebook.confirmSection', { name: store.section?.name, count: store.section?.pages.length ?? 0 }) }}
      </p>
      <button
        ref="cancelButton"
        type="button"
        @click="finish"
      >
        {{ t('markdx.notebook.cancel') }}
      </button>
      <button
        type="button"
        @click="remove"
      >
        {{ t('markdx.notebook.moveToTrash') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useNotebookStore } from '@/store/markdxNotebook'
import NameForm from './nameForm.vue'

const { t } = useI18n()
const store = useNotebookStore()

const tablist = ref<HTMLElement | null>(null)
const cancelButton = ref<HTMLButtonElement | null>(null)
const mode = ref<'' | 'rename' | 'remove'>('')

// The loose pages of the notebook folder are shown as a section, but they are
// not a folder of their own: it cannot be renamed, moved or deleted.
const real = computed(() => !!store.section?.name)

const tabId = (name: string): string => `nb-tab-${encodeURIComponent(name || 'loose').replace(/%/g, '_')}`

const focusSelectedTab = async (): Promise<void> => {
  await nextTick()
  tablist.value?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
}

const finish = (): void => {
  mode.value = ''
  focusSelectedTab()
}

const onTabKey = (event: KeyboardEvent): void => {
  const sections = store.tree?.sections ?? []
  const at = sections.findIndex((s) => s.name === store.section?.name)
  const target =
    event.key === 'ArrowRight'
      ? at + 1
      : event.key === 'ArrowLeft'
        ? at - 1
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? sections.length - 1
            : -1
  if (target < 0 || !sections.length) return
  event.preventDefault()
  store.select(sections[(target + sections.length) % sections.length].name)
  focusSelectedTab()
}

const rename = async (name: string): Promise<void> => {
  if (await store.renameSection(name)) finish()
}

const remove = async (): Promise<void> => {
  const done = await store.removeSection()
  mode.value = ''
  if (done) focusSelectedTab()
}

const move = async (by: -1 | 1): Promise<void> => {
  await store.moveSection(by)
}

watch(mode, async (next) => {
  if (next === 'remove') {
    await nextTick()
    cancelButton.value?.focus()
  }
})

// A section made from the palette or the button starts with a placeholder name.
watch(() => store.renameRequest, () => {
  mode.value = 'rename'
})

// A different section is a different thing to rename.
watch(() => store.section?.name, () => {
  if (mode.value) mode.value = ''
})
</script>

<style scoped>
.nb-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  padding: 4px 12px;
  color: var(--editorColor);
  background: var(--editorBgColor);
  border-bottom: 1px solid var(--editorColor10);
}
.nb-tabs {
  display: flex;
  flex: 1 1 auto;
  gap: 2px;
  min-width: 0;
  overflow-x: auto;
}
.nb-tab {
  flex: 0 0 auto;
  padding: 5px 12px;
  color: var(--editorColor);
  background: transparent;
  border: 0;
  border-bottom: 3px solid transparent;
  cursor: pointer;
}
/* Selection is shown by weight and an underline as well as by colour. */
.nb-tab[aria-selected='true'] {
  font-weight: 700;
  border-bottom-color: var(--editorColor);
  background: var(--editorColor10);
}
.nb-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.nb-actions button,
.nb-confirm button {
  font-size: 12px;
  color: var(--editorColor);
  background: var(--editorColor10);
  border: 1px solid var(--editorColor20);
  border-radius: 4px;
  padding: 2px 8px;
  cursor: pointer;
}
.nb-bar button:disabled {
  opacity: 0.5;
}
.nb-bar button:focus-visible {
  outline: 2px solid var(--editorColor);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--editorBgColor);
}
.nb-confirm {
  display: flex;
  flex: 1 0 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.nb-confirm p {
  margin: 0;
}
</style>
