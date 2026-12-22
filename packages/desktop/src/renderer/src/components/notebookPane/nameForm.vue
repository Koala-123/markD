<template>
  <form
    class="nb-name-form"
    @submit.prevent="emit('submit', name)"
    @keydown.esc.stop.prevent="emit('cancel')"
  >
    <label :for="id">{{ label }}</label>
    <input
      :id="id"
      ref="input"
      v-model="name"
      type="text"
      maxlength="100"
      autocomplete="off"
      spellcheck="false"
    >
    <button type="submit">
      {{ t('markdx.notebook.save') }}
    </button>
    <button
      type="button"
      @click="emit('cancel')"
    >
      {{ t('markdx.notebook.cancel') }}
    </button>
  </form>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{ label: string; initial: string }>()
const emit = defineEmits<{ submit: [name: string]; cancel: [] }>()

const { t } = useI18n()
const id = `nb-name-${Math.random().toString(36).slice(2, 8)}`
const name = ref(props.initial)
const input = ref<HTMLInputElement | null>(null)

onMounted(() => {
  input.value?.focus()
  input.value?.select()
})
</script>

<style scoped>
.nb-name-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px 0;
}
.nb-name-form label {
  flex: 1 0 100%;
  font-size: 12px;
}
.nb-name-form button {
  font-size: 12px;
  color: var(--editorColor);
  background: var(--editorColor10);
  border: 1px solid var(--editorColor20);
  border-radius: 4px;
  padding: 2px 8px;
  cursor: pointer;
}
.nb-name-form input {
  flex: 1 1 120px;
  min-width: 0;
  padding: 3px 6px;
  color: var(--editorColor);
  background: var(--editorBgColor);
  border: 1px solid var(--editorColor30);
  border-radius: 4px;
}
</style>
