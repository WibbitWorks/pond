<script setup lang="ts">
import type { ConnectionView } from '@pond/shared'
import { computed, onMounted, ref } from 'vue'
import { api, errorMessage } from '../../api'
import { useAuthStore } from '../../stores/auth'
import { SIMPLEFIN_URL } from './simplefin'

/**
 * "Sync now" and bank warnings for the accounts on screen. Connections are the household's, so
 * only an administrator sees this; it shows nothing when no bank feeds these accounts.
 */
const props = defineProps<{ accountIds: string[] }>()
const emit = defineEmits<{ synced: [] }>()

const auth = useAuthStore()
const connections = ref<ConnectionView[]>([])
const busy = ref(false)
const error = ref('')
const notice = ref('')

const mine = computed(() =>
  connections.value.filter(
    (c) => c.status !== 'revoked' && c.accounts.some((a) => props.accountIds.includes(a.id)),
  ),
)
/** The one synced longest ago, so the line never claims more than is true. */
const lastSynced = computed(() => {
  const times = mine.value.map((c) => c.lastSyncedAt)
  if (times.some((t) => !t)) return 'Never'
  return new Date((times as string[]).sort()[0]!).toLocaleString()
})

onMounted(async () => {
  if (!auth.user?.isAdmin) return
  try {
    connections.value = (
      await api<{ connections: ConnectionView[] }>('/api/connections')
    ).connections
  } catch (e) {
    error.value = errorMessage(e)
  }
})

interface SyncResponse {
  summary: {
    ok: boolean
    error: string | null
    inserted: number
    updated: number
    removed: number
    newAccounts: number
  }
  connection: ConnectionView
}

/** Syncs each connection behind these accounts; one that fails doesn't stop the others. */
async function sync() {
  busy.value = true
  error.value = notice.value = ''
  const total = { inserted: 0, updated: 0, removed: 0, newAccounts: 0 }
  const problems: string[] = []
  let synced = false
  for (const { id } of mine.value) {
    try {
      const r = await api<SyncResponse>(`/api/connections/${id}/sync`, { method: 'POST', body: {} })
      connections.value = connections.value.map((c) => (c.id === id ? r.connection : c))
      if (!r.summary.ok) {
        if (r.summary.error) problems.push(r.summary.error)
        continue
      }
      synced = true
      total.inserted += r.summary.inserted
      total.updated += r.summary.updated
      total.removed += r.summary.removed
      total.newAccounts += r.summary.newAccounts
    } catch (e) {
      problems.push(errorMessage(e))
    }
  }
  if (synced)
    notice.value =
      `Synced: ${total.inserted} new, ${total.updated} updated, ${total.removed} removed.` +
      (total.newAccounts
        ? ` ${total.newAccounts} new account(s) found; choose a Space for them in Settings.`
        : '')
  error.value = problems.join(' ')
  busy.value = false
  emit('synced')
}
</script>

<template>
  <div v-if="mine.length || error" class="mb-4">
    <div v-if="mine.length" class="d-flex align-center ga-3 flex-wrap mb-2">
      <v-btn variant="tonal" prepend-icon="mdi-sync" :loading="busy" @click="sync">Sync now</v-btn>
      <span class="text-body-2 text-medium-emphasis">Last synced: {{ lastSynced }}</span>
    </div>
    <template v-for="c in mine" :key="c.id">
      <v-alert v-if="c.lastError" type="warning" variant="tonal" density="compact" class="mb-2">
        {{ c.lastError }}
        <div class="mt-1">
          <a :href="SIMPLEFIN_URL" target="_blank" rel="noopener noreferrer" class="text-reset"
            >Open SimpleFIN</a
          >
          to reconnect a bank, then sync again.
        </div>
      </v-alert>
    </template>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-2">{{
      error
    }}</v-alert>
    <v-alert
      v-if="notice"
      type="info"
      variant="tonal"
      density="compact"
      class="mb-2"
      role="status"
      closable
      @click:close="notice = ''"
      >{{ notice }}</v-alert
    >
  </div>
</template>
