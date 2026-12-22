<template>
  <section
    class="nb-side"
    :aria-label="t('markdx.notebook.label')"
  >
    <template v-if="store.tree">
      <div
        class="nb-search"
        role="search"
      >
        <label for="nb-search-input">{{ t('markdx.notebook.search') }}</label>
        <input
          id="nb-search-input"
          type="search"
          :value="store.query"
          autocomplete="off"
          spellcheck="false"
          @input="store.search(($event.target as HTMLInputElement).value)"
          @keydown.esc="store.clearSearch()"
        >
      </div>

      <div
        v-if="store.query.trim()"
        class="nb-results"
      >
        <p v-if="store.searched && !store.hits.length">
          {{ t('markdx.notebook.noResults') }}
        </p>
        <ul
          v-else
          :aria-label="t('markdx.notebook.results')"
        >
          <li
            v-for="hit in store.hits"
            :key="hit.path"
          >
            <button
              type="button"
              class="nb-page"
              @click="openHit(hit)"
            >
              <span class="nb-page-title">{{ hit.file.replace(/\.(md|markdown)$/i, '') }}</span>
              <span class="nb-page-where">{{ hit.section || t('markdx.notebook.loose') }}</span>
              <span
                v-if="hit.snippet"
                class="nb-page-snippet"
              >{{ hit.snippet }}</span>
            </button>
          </li>
        </ul>
      </div>

      <div
        v-else
        id="nb-pages"
        role="tabpanel"
        :aria-labelledby="selectedTab"
      >
        <ul
          v-if="store.section?.pages.length"
          class="nb-list"
          :aria-label="t('markdx.notebook.pagesIn', { section: store.section.name || t('markdx.notebook.loose') })"
        >
          <li
            v-for="entry in store.section.pages"
            :key="entry.path"
          >
            <button
              type="button"
              class="nb-page"
              :aria-current="entry.path === page?.path ? 'page' : undefined"
              @click="store.open(entry.path)"
            >
              <span class="nb-page-title">{{ entry.title }}</span>
            </button>
          </li>
        </ul>
        <p v-else>
          {{ t('markdx.notebook.noPages') }}
        </p>

        <div
          class="nb-actions"
          role="toolbar"
          :aria-label="t('markdx.notebook.pageActions')"
        >
          <button
            type="button"
            @click="store.addPage()"
          >
            {{ t('markdx.notebook.newPage') }}
          </button>
          <button
            type="button"
            :disabled="!page"
            @click="mode = 'rename'"
          >
            {{ t('markdx.notebook.rename') }}
          </button>
          <button
            type="button"
            :disabled="!page"
            @click="page && store.movePage(page, -1)"
          >
            {{ t('markdx.notebook.movePageUp') }}
          </button>
          <button
            type="button"
            :disabled="!page"
            @click="page && store.movePage(page, 1)"
          >
            {{ t('markdx.notebook.movePageDown') }}
          </button>
          <button
            type="button"
            :disabled="!page"
            @click="mode = 'remove'"
          >
            {{ t('markdx.notebook.delete') }}
          </button>
        </div>
        <name-form
          v-if="mode === 'rename' && page"
          :label="t('markdx.notebook.renamePage', { name: page.title })"
          :initial="page.title"
          @submit="rename"
          @cancel="mode = ''"
        />
        <div
          v-if="mode === 'remove' && page"
          class="nb-confirm"
          role="alertdialog"
          aria-labelledby="nb-remove-page"
          @keydown.esc.stop.prevent="mode = ''"
        >
          <p id="nb-remove-page">
            {{ t('markdx.notebook.confirmPage', { name: page.title }) }}
          </p>
          <button
            ref="cancelButton"
            type="button"
            @click="mode = ''"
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
        <p
          v-if="!page && store.section?.pages.length"
          class="nb-hint"
        >
          {{ t('markdx.notebook.openAPage') }}
        </p>
      </div>
    </template>

    <div
      v-else
      class="nb-empty"
    >
      <h2>{{ t('markdx.notebook.emptyTitle') }}</h2>
      <p>{{ t('markdx.notebook.emptyText') }}</p>
      <button
        type="button"
        @click="store.start('create')"
      >
        {{ t('markdx.notebook.create') }}
      </button>
      <button
        type="button"
        @click="store.start('open')"
      >
        {{ t('markdx.notebook.openFolder') }}
      </button>
    </div>

    <p
      class="nb-say"
      :class="{ problem: store.said?.problem }"
      role="status"
    >
      {{ message }}
    </p>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useNotebookStore } from '@/store/markdxNotebook'
import type { NotebookHit } from '@shared/types/markdxNotebook'
import NameForm from './nameForm.vue'

const { t } = useI18n()
const store = useNotebookStore()

const mode = ref<'' | 'rename' | 'remove'>('')
const cancelButton = ref<HTMLButtonElement | null>(null)

const page = computed(() => store.currentPage)
const selectedTab = computed(() => `nb-tab-${encodeURIComponent(store.section?.name || 'loose').replace(/%/g, '_')}`)
const message = computed(() => (store.said ? t(store.said.key, store.said.params ?? {}) : ''))

const rename = async (name: string): Promise<void> => {
  if (page.value && (await store.renamePage(page.value, name))) mode.value = ''
}

const remove = async (): Promise<void> => {
  if (page.value) await store.removePage(page.value)
  mode.value = ''
}

const openHit = (hit: NotebookHit): void => {
  store.select(hit.section)
  store.open(hit.path)
}

watch(mode, async (next) => {
  if (next === 'remove') {
    await nextTick()
    cancelButton.value?.focus()
  }
})

// Another page is another thing to rename or delete.
watch(page, () => {
  mode.value = ''
})
</script>

<style scoped>
.nb-side {
  flex: 0 0 240px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 8px 10px;
  overflow-y: auto;
  color: var(--editorColor);
  background: var(--editorBgColor);
  border-right: 1px solid var(--editorColor10);
}
.nb-search {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
}
.nb-search input {
  padding: 4px 6px;
  color: var(--editorColor);
  background: var(--editorBgColor);
  border: 1px solid var(--editorColor30);
  border-radius: 4px;
}
.nb-list,
.nb-results ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.nb-page {
  display: flex;
  flex-direction: column;
  gap: 1px;
  width: 100%;
  padding: 5px 8px;
  text-align: left;
  color: var(--editorColor);
  background: transparent;
  border: 0;
  border-left: 3px solid transparent;
  border-radius: 3px;
  cursor: pointer;
}
.nb-page:hover {
  background: var(--editorColor10);
}
/* The open page is marked by weight and a bar, not by colour alone. */
.nb-page[aria-current='page'] {
  font-weight: 700;
  border-left-color: var(--editorColor);
  background: var(--editorColor10);
}
.nb-page-where,
.nb-page-snippet,
.nb-hint {
  font-size: 11px;
  opacity: 0.75;
}
.nb-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 8px;
}
.nb-actions button,
.nb-confirm button,
.nb-empty button {
  font-size: 12px;
  color: var(--editorColor);
  background: var(--editorColor10);
  border: 1px solid var(--editorColor20);
  border-radius: 4px;
  padding: 2px 8px;
  cursor: pointer;
}
.nb-side button:disabled {
  opacity: 0.5;
}
.nb-side button:focus-visible,
.nb-side input:focus-visible {
  outline: 2px solid var(--editorColor);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--editorBgColor);
}
.nb-confirm {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}
.nb-confirm p {
  flex: 1 0 100%;
  margin: 0;
}
.nb-empty h2 {
  margin: 0 0 6px;
  font-size: 15px;
}
.nb-empty button {
  display: block;
  margin-top: 6px;
}
.nb-say {
  min-height: 1.2em;
  margin: auto 0 0;
  font-size: 12px;
}
.nb-say.problem {
  font-weight: 700;
}
</style>
