<script setup lang="ts">
import type { ConnectionView } from '@pond/shared'
import { ref, watch } from 'vue'
import { api } from '../../api'
import { FormDialog } from '../common'
import { useAction } from '../../composables/useAction'

/**
 * Paste a SimpleFIN Setup Token to link one SimpleFIN account (docs/simplefin-setup-design.md).
 * The token is single-use: the server exchanges it once, stores the resulting access encrypted,
 * and we clear it from this form right away. The name says whose SimpleFIN login it is.
 */
const open = defineModel<boolean>({ required: true })
/** True when no SimpleFIN account is linked yet, so a plain name can be filled in. */
const props = defineProps<{ first: boolean }>()
export interface ConnectResult {
  connection: ConnectionView
  /** How many bank accounts SimpleFIN listed, or null when listing them failed. */
  found: number | null
}
const emit = defineEmits<{ connected: [result: ConnectResult] }>()

const { busy, error, run } = useAction()
const token = ref('')
const label = ref('')

watch(open, (isOpen) => {
  if (!isOpen) return
  token.value = ''
  label.value = props.first ? 'SimpleFIN' : ''
  error.value = ''
})

async function connect() {
  const r = await run(() =>
    api<{ connection: ConnectionView; discovery: { found: number } | null }>('/api/connections', {
      method: 'POST',
      body: { setupToken: token.value.trim(), label: label.value.trim() },
    }),
  )
  token.value = '' // never keep it around
  if (r) {
    open.value = false
    emit('connected', { connection: r.connection, found: r.discovery?.found ?? null })
  }
}
</script>

<template>
  <FormDialog
    v-model="open"
    title="Connect SimpleFIN"
    submit-label="Connect SimpleFIN"
    :busy="busy"
    :error="error"
    :submit-disabled="token.trim().length < 8 || !label.trim()"
    @submit="connect"
  >
    <p class="text-body-2 mb-4">
      One setup token links one SimpleFIN account, with every bank you've added to it. Create the
      token in
      <a
        href="https://bridge.simplefin.org/simplefin/create"
        target="_blank"
        rel="noopener noreferrer"
        >SimpleFIN</a
      >
      and paste it below. A token works once.
    </p>
    <v-text-field
      v-model="label"
      label="Whose SimpleFIN account is this?"
      hint="For example: Andrew, or Sam's business"
      persistent-hint
      :autofocus="!first"
    />
    <v-textarea
      v-model="token"
      label="SimpleFIN setup token"
      rows="3"
      auto-grow
      autocomplete="off"
      spellcheck="false"
      class="mt-2"
      :autofocus="first"
    />
  </FormDialog>
</template>
