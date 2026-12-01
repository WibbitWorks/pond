<script setup lang="ts">
import type { ConnectionView } from '@pond/shared'
import { onMounted, ref } from 'vue'
import { api } from '../../api'
import { useAction } from '../../composables/useAction'
import ConnectSimpleFinDialog, { type ConnectResult } from './ConnectSimpleFinDialog.vue'
import ConnectionCard from './ConnectionCard.vue'

/**
 * The SimpleFIN section of Settings: the steps for a first connection, then one card for each
 * SimpleFIN account linked (docs/simplefin-setup-design.md).
 */
const SIMPLEFIN_URL = 'https://bridge.simplefin.org/simplefin'
const { busy, error, run } = useAction()
const connections = ref<ConnectionView[]>([])
const connectOpen = ref(false)
const loaded = ref(false)
const notice = ref('')

async function load() {
  const r = await run(() => api<{ connections: ConnectionView[] }>('/api/connections'))
  if (r) connections.value = r.connections
  loaded.value = true
}
onMounted(load)

/** Replace one connection in place when the server returned a fresh copy; otherwise reload. */
function changed(updated?: ConnectionView) {
  if (!updated) return load()
  connections.value = connections.value.map((c) => (c.id === updated.id ? updated : c))
}
async function connected(r: ConnectResult) {
  notice.value =
    r.found === null
      ? ''
      : r.found === 0
        ? 'Connected. SimpleFIN has no accounts yet: add your banks in SimpleFIN, then use Try again.'
        : `Connected. ${r.found} account${r.found === 1 ? '' : 's'} found. Choose a Space for each one you want Pond to track.`
  connections.value = [...connections.value, r.connection]
  await load()
}
</script>

<template>
  <div class="d-flex align-center mb-3 ga-3 flex-wrap">
    <h2 class="text-h6">SimpleFIN</h2>
    <v-spacer />
    <v-btn
      v-if="connections.length"
      color="primary"
      prepend-icon="mdi-plus"
      @click="connectOpen = true"
      >Add another SimpleFIN account</v-btn
    >
  </div>
  <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{
    error
  }}</v-alert>
  <v-alert
    v-if="notice"
    type="success"
    variant="tonal"
    density="compact"
    class="mb-4"
    role="status"
    closable
    @click:close="notice = ''"
    >{{ notice }}</v-alert
  >

  <v-card v-if="loaded && !busy && connections.length === 0" border flat class="mb-4">
    <v-card-text>
      <p class="mb-3">
        Pond brings in your accounts and transactions through SimpleFIN, a service that reads your
        banks for you. It can't move money.
      </p>
      <ol class="mb-4 ps-5">
        <li>
          <a :href="SIMPLEFIN_URL" target="_blank" rel="noopener noreferrer">Open SimpleFIN</a> and
          add your banks there.
        </li>
        <li>Create a setup token.</li>
        <li>Paste it here.</li>
      </ol>
      <v-btn color="primary" prepend-icon="mdi-link-variant" @click="connectOpen = true"
        >Connect SimpleFIN</v-btn
      >
    </v-card-text>
  </v-card>

  <ConnectionCard
    v-for="c in connections"
    :key="c.id"
    :connection="c"
    @changed="changed"
    @removed="load"
  />
  <p v-if="connections.length" class="text-body-2 text-medium-emphasis">
    To add or change banks, use
    <a :href="SIMPLEFIN_URL" target="_blank" rel="noopener noreferrer">SimpleFIN</a>. Pond finds new
    accounts the next time it syncs.
  </p>

  <ConnectSimpleFinDialog
    v-model="connectOpen"
    :first="connections.length === 0"
    @connected="connected"
  />
</template>
