<script setup lang="ts">
import type { ConnectionAccountView, ConnectionView } from '@pond/shared'
import { computed, ref } from 'vue'
import { api } from '../../api'
import { useAction } from '../../composables/useAction'
import { useSpacesStore } from '../../stores/spaces'
import { SIMPLEFIN_URL } from './simplefin'

/** One SimpleFIN account: its status, its bank accounts (with a Space for each), and sync controls. */
const props = defineProps<{ connection: ConnectionView }>()
const emit = defineEmits<{ changed: [connection?: ConnectionView]; removed: [] }>()

const spaces = useSpacesStore()
const { busy, error, run } = useAction()
const notice = ref('')
const confirmDisconnect = ref(false)

const spaceItems = computed(() => [
  { title: 'Not tracked', value: null },
  ...spaces.spaces.map((s) => ({ title: s.name, value: s.id })),
])
/** An account in a Space that isn't listed (it's archived) says so instead of showing an id. */
const spaceName = (id: string) => spaces.spaces.find((s) => s.id === id)?.name ?? 'another Space'
/** Marks a choice that is an account rather than a Space. */
const MATCH = 'match:'
const itemsFor = (a: ConnectionAccountView) => [
  ...spaceItems.value,
  ...(a.primarySpaceId && !spaces.spaces.some((s) => s.id === a.primarySpaceId)
    ? [{ title: 'In an archived Space', value: a.primarySpaceId }]
    : []),
  ...(a.matches ?? []).map((m) => ({
    title: `It's my "${m.name}" (${spaceName(m.spaceId)})`,
    value: MATCH + m.id,
  })),
]

/** The match waiting for a yes, since it can't be undone. */
const matching = ref<{
  account: ConnectionAccountView
  existing: NonNullable<ConnectionAccountView['matches']>[number]
} | null>(null)

function choose(a: ConnectionAccountView, value: string | null) {
  if (!value?.startsWith(MATCH)) return assign(a, value)
  const existing = a.matches!.find((m) => MATCH + m.id === value)!
  matching.value = { account: a, existing }
}

async function match() {
  const { account, existing } = matching.value!
  notice.value = ''
  const done = await run(() =>
    api(`/api/connections/${props.connection.id}/accounts/${account.id}/match`, {
      method: 'POST',
      body: { existingAccountId: existing.id },
    }),
  )
  matching.value = null
  emit('changed')
  if (done) notice.value = 'Matched. Use "Sync now" to bring in its transactions.'
}
/** Linked, but SimpleFIN's list of accounts never came back (or came back empty). */
const noAccounts = computed(
  () => props.connection.status !== 'revoked' && props.connection.accounts.length === 0,
)
const status = computed(() => {
  if (props.connection.status === 'active' && noAccounts.value)
    return {
      text: props.connection.lastError ? "Connected, couldn't list the accounts" : 'Connected',
      color: props.connection.lastError ? 'warning' : 'secondary',
      icon: props.connection.lastError ? 'mdi-alert-outline' : 'mdi-check-circle-outline',
    }
  switch (props.connection.status) {
    case 'active':
      return { text: 'Connected', color: 'secondary', icon: 'mdi-check-circle-outline' }
    case 'error':
      return { text: 'Needs attention', color: 'warning', icon: 'mdi-alert-outline' }
    default:
      return { text: 'Disconnected', color: undefined, icon: 'mdi-link-off' }
  }
})
const lastSynced = computed(() =>
  props.connection.lastSyncedAt
    ? new Date(props.connection.lastSyncedAt).toLocaleString()
    : 'Never',
)
const typeLabel = (t: string) => t.replace('_', ' ').replace(/^./, (c) => c.toUpperCase())
const live = computed(() => props.connection.status !== 'revoked')
const hasUnassigned = computed(() =>
  props.connection.accounts.some((a) => a.primarySpaceId === null),
)

async function assign(a: ConnectionAccountView, spaceId: string | null) {
  notice.value = ''
  const done = await run(() =>
    api(`/api/connections/${props.connection.id}/accounts/${a.id}`, {
      method: 'PATCH',
      body: { primarySpaceId: spaceId },
    }),
  )
  emit('changed') // refresh either way so a refused change snaps back
  if (done && spaceId) notice.value = 'Saved. Use "Sync now" to bring in its transactions.'
}

async function sync() {
  notice.value = ''
  const r = await run(() =>
    api<{
      summary: {
        ok: boolean
        error: string | null
        inserted: number
        updated: number
        removed: number
        newAccounts: number
        warnings: string[]
      }
      connection: ConnectionView
    }>(`/api/connections/${props.connection.id}/sync`, { method: 'POST', body: {} }),
  )
  if (!r) return
  const s = r.summary
  notice.value = s.ok
    ? `Synced: ${s.inserted} new, ${s.updated} updated, ${s.removed} removed.` +
      (s.newAccounts ? ` ${s.newAccounts} new account(s) found; choose a Space for them.` : '')
    : ''
  if (!s.ok && s.error) error.value = s.error
  emit('changed', r.connection)
}

async function refreshAccounts() {
  notice.value = ''
  const r = await run(() =>
    api<{ discovery: { found: number; added: number }; connection: ConnectionView }>(
      `/api/connections/${props.connection.id}/discover`,
      {
        method: 'POST',
        body: {},
      },
    ),
  )
  if (r) {
    notice.value = r.discovery.found
      ? `${r.discovery.found} account${r.discovery.found === 1 ? '' : 's'} found. Choose a Space for each one you want Pond to track.`
      : 'SimpleFIN has no accounts for this login yet. Add your banks in SimpleFIN, then try again.'
    emit('changed', r.connection)
  }
}

/** Disconnects, or for one already disconnected with nothing imported, removes it. */
async function remove() {
  const done = await run(() => api(`/api/connections/${props.connection.id}`, { method: 'DELETE' }))
  confirmDisconnect.value = false
  if (done) emit('removed')
}

async function disconnect() {
  if (!confirmDisconnect.value) {
    confirmDisconnect.value = true
    return
  }
  await remove()
}
</script>

<template>
  <v-card border flat class="mb-4">
    <v-card-title class="d-flex align-center flex-wrap ga-2">
      <span>{{ connection.label }}</span>
      <v-chip size="small" :color="status.color" :prepend-icon="status.icon">{{
        status.text
      }}</v-chip>
    </v-card-title>
    <v-card-subtitle>Last synced: {{ lastSynced }}</v-card-subtitle>

    <v-card-text>
      <v-alert
        v-if="connection.lastError"
        type="warning"
        variant="tonal"
        density="compact"
        class="mb-3"
      >
        {{ connection.lastError }}
        <div v-if="live" class="mt-1">
          <a :href="SIMPLEFIN_URL" target="_blank" rel="noopener noreferrer" class="text-reset"
            >Open SimpleFIN</a
          >
          to reconnect a bank, then {{ noAccounts ? 'try again' : 'sync again' }}.
        </div>
      </v-alert>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-3">{{
        error
      }}</v-alert>
      <v-alert
        v-if="notice"
        type="info"
        variant="tonal"
        density="compact"
        class="mb-3"
        role="status"
        >{{ notice }}</v-alert
      >
      <v-alert
        v-if="live && hasUnassigned"
        type="info"
        variant="outlined"
        density="compact"
        class="mb-3"
      >
        Choose a Space for each account you want Pond to track. Accounts left as "Not tracked" stay
        hidden.
      </v-alert>

      <v-table v-if="connection.accounts.length" density="comfortable">
        <thead>
          <tr>
            <th scope="col">Account</th>
            <th scope="col">Type</th>
            <th scope="col" style="min-width: 220px">Space</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in connection.accounts" :key="a.id">
            <td>
              {{ a.name }}
              <div v-if="a.institutionName" class="text-caption text-medium-emphasis">
                {{ a.institutionName }}
              </div>
            </td>
            <td>{{ typeLabel(a.type) }}</td>
            <td>
              <v-select
                :model-value="a.primarySpaceId"
                :items="itemsFor(a)"
                :aria-label="`Space for ${a.name}`"
                density="compact"
                hide-details
                :disabled="busy || !live"
                @update:model-value="(v: string | null) => choose(a, v)"
              />
            </td>
          </tr>
        </tbody>
      </v-table>
      <p v-else-if="live" class="text-medium-emphasis">
        {{
          connection.lastError
            ? "Your SimpleFIN access is saved, so you don't need a new token. Try again in a moment."
            : 'No accounts yet. Add your banks in SimpleFIN, then try again.'
        }}
      </p>
      <p v-else class="text-medium-emphasis">No accounts found yet.</p>
    </v-card-text>

    <v-card-actions v-if="live" class="px-4 pb-3">
      <v-btn
        v-if="!noAccounts"
        color="primary"
        prepend-icon="mdi-sync"
        :loading="busy"
        @click="sync"
        >Sync now</v-btn
      >
      <v-btn
        v-else
        color="primary"
        prepend-icon="mdi-refresh"
        :loading="busy"
        @click="refreshAccounts"
        >Try again</v-btn
      >
      <v-spacer />
      <v-btn
        variant="text"
        :color="confirmDisconnect ? 'error' : undefined"
        :disabled="busy"
        @click="disconnect"
      >
        {{ confirmDisconnect ? 'Click again to disconnect' : 'Disconnect' }}
      </v-btn>
    </v-card-actions>
    <v-card-text v-if="live" class="pt-0 text-body-2 text-medium-emphasis">
      Disconnecting makes Pond forget the access address{{
        connection.accounts.length ? ', and keeps what was already imported' : ' and removes this'
      }}. SimpleFIN doesn't let apps cancel it, so to stop access completely, also turn it off in
      your SimpleFIN account.
    </v-card-text>
    <template v-else>
      <v-card-text v-if="connection.accounts.length" class="pt-0 text-body-2">
        Disconnected. What was already imported is kept. To stop access completely, also turn it off
        in your SimpleFIN account.
      </v-card-text>
      <v-card-actions v-else class="px-4 pb-3">
        <v-btn variant="text" :disabled="busy" @click="remove">Remove from list</v-btn>
        <span class="text-body-2 text-medium-emphasis">
          Nothing was imported. To stop access completely, turn it off in your SimpleFIN account.
        </span>
      </v-card-actions>
    </template>
    <v-dialog
      :model-value="matching !== null"
      max-width="440"
      @update:model-value="matching = null"
    >
      <v-card v-if="matching">
        <v-card-title class="pt-4">Same account?</v-card-title>
        <v-card-text>
          "{{ matching.account.name }}" from your bank will feed your account "{{
            matching.existing.name
          }}" in {{ spaceName(matching.existing.spaceId) }}. Your account keeps its history, and
          transactions you already entered or imported aren't added twice. This can't be undone.
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" :disabled="busy" @click="matching = null">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="busy" @click="match">Match them</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-card>
</template>
