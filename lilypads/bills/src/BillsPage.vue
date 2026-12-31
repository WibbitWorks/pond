<script setup lang="ts">
import { usePadHost } from '@pond/sdk/client'
import { formatCents, formatMoney, parseCents } from '@pond/shared'
import { computed, onMounted, ref } from 'vue'
import { EVERY, EVERY_LABELS, isRealDate, type Every } from './logic'

interface Bill {
  id: string
  name: string
  amountCents: number
  amountVaries: boolean
  every: Every
  nextDate: string
  paused: boolean
}
interface Due {
  billId: string
  name: string
  dueDate: string
  amountCents: number
  amountVaries: boolean
  status: 'paid' | 'due' | 'not_seen'
  canPay: boolean
  markId: string | null
  canUndo: boolean
  confirmation: string | null
}
interface Payment {
  markId: string
  dueDate: string
  paidDate: string
  amountCents: number
  confirmation: string | null
}

const STATUS = {
  paid: { text: 'Paid', icon: 'mdi-check-circle-outline' },
  due: { text: 'Due', icon: 'mdi-calendar-outline' },
  not_seen: { text: 'Not seen yet', icon: 'mdi-help-circle-outline' },
}

const host = usePadHost()
const bills = ref<Bill[]>([])
const due = ref<Due[]>([])
const sums = ref({ monthlyCents: 0, yearlyCents: 0 })
const error = ref('')
const loading = ref(true)
const busy = ref(false)

/** The person's own date, as YYYY-MM-DD. */
function today(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}
function when(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: y === new Date().getFullYear() ? undefined : 'numeric',
  })
}
const amount = (b: { amountCents: number; amountVaries: boolean }) =>
  `${b.amountVaries ? 'about ' : ''}${formatMoney(b.amountCents)}`

async function load() {
  try {
    const r = await host.api.get<{ bills: Bill[]; due: Due[]; totals: typeof sums.value }>(
      '/bills',
      { today: today() },
    )
    bills.value = r.bills
    due.value = r.due
    sums.value = r.totals
  } catch {
    error.value = "Couldn't load your bills."
  } finally {
    loading.value = false
  }
}
async function run(action: () => Promise<unknown>): Promise<boolean> {
  error.value = ''
  busy.value = true
  let ok = true
  try {
    await action()
  } catch {
    error.value = "Couldn't save that. Please try again."
    ok = false
  }
  await load()
  busy.value = false
  return ok
}

// ----- paid, and the confirmation number -----
/** The box that asks for a number: a date being marked paid (no markId), or one already paid. */
const asking = ref<{ billId: string; name: string; dueDate: string; markId: string | null } | null>(
  null,
)
const number = ref('')
function ask(
  billId: string,
  billName: string,
  p: { dueDate: string; markId: string | null; confirmation: string | null },
) {
  asking.value = { billId, name: billName, dueDate: p.dueDate, markId: p.markId }
  number.value = p.confirmation ?? ''
}
async function saveNumber() {
  const a = asking.value
  if (!a || busy.value) return
  const ok = await run(() =>
    a.markId
      ? host.api.patch(`/bills/${a.billId}/paid/${a.markId}`, { confirmation: number.value })
      : host.api.post(`/bills/${a.billId}/paid`, {
          dueDate: a.dueDate,
          today: today(),
          confirmation: number.value,
        }),
  )
  if (!ok) return
  asking.value = null
  if (history.value) await loadHistory(history.value)
}

// Undo removes the number with the payment, so ask first when there is one.
const undoing = ref<Due | null>(null)
async function undo(d: Due) {
  await run(() => host.api.del(`/bills/${d.billId}/paid/${d.markId}`))
  undoing.value = null
}

// ----- everything paid for one bill -----
const history = ref<Bill | null>(null)
const payments = ref<Payment[] | null>(null)
async function loadHistory(b: Bill) {
  try {
    payments.value = (await host.api.get<{ payments: Payment[] }>(`/bills/${b.id}/paid`)).payments
  } catch {
    error.value = "Couldn't load the payments."
    history.value = null
  }
}
function showHistory(b: Bill) {
  payments.value = null
  history.value = b
  void loadHistory(b)
}

const pause = (b: Bill) => run(() => host.api.patch(`/bills/${b.id}`, { paused: !b.paused }))

// ----- add or change -----
const open = ref(false)
const editing = ref<Bill | null>(null)
const name = ref('')
const amountText = ref('')
const varies = ref(false)
const every = ref<Every>('monthly')
const nextDate = ref('')
const choices = EVERY.map((value) => ({ value, title: EVERY_LABELS[value] }))

const cents = computed(() => {
  try {
    const n = parseCents(amountText.value)
    return n > 0 ? n : null
  } catch {
    return null
  }
})
const ready = computed(
  () => !!name.value.trim() && cents.value !== null && isRealDate(nextDate.value),
)

function edit(b: Bill | null) {
  editing.value = b
  name.value = b?.name ?? ''
  amountText.value = b ? formatCents(b.amountCents) : ''
  varies.value = b?.amountVaries ?? false
  every.value = b?.every ?? 'monthly'
  nextDate.value = b?.nextDate ?? ''
  open.value = true
}
async function save() {
  if (!ready.value) return
  const body = {
    name: name.value,
    amountCents: cents.value,
    amountVaries: varies.value,
    every: every.value,
    nextDate: nextDate.value,
  }
  const b = editing.value
  const ok = await run(() =>
    b ? host.api.patch(`/bills/${b.id}`, body) : host.api.post('/bills', body),
  )
  if (ok) open.value = false
}

// ----- remove -----
const removing = ref<Bill | null>(null)
async function remove() {
  const b = removing.value
  if (!b) return
  await run(() => host.api.del(`/bills/${b.id}`))
  removing.value = null
}

onMounted(load)
</script>

<template>
  <div class="d-flex align-center mb-4">
    <h1 class="text-h5 mr-auto">Bills</h1>
    <v-btn v-if="host.canEdit" color="primary" prepend-icon="mdi-plus" @click="edit(null)"
      >Add a bill</v-btn
    >
  </div>
  <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-3">{{
    error
  }}</v-alert>
  <v-progress-linear v-if="loading" indeterminate />
  <p v-else-if="bills.length === 0" class="text-medium-emphasis">
    No bills yet. Add the things you pay again and again, like rent, electricity or a streaming
    service.
  </p>

  <template v-else>
    <v-card variant="outlined" class="mb-4" title="Due soon" subtitle="The next 30 days">
      <v-card-text v-if="due.length === 0">Nothing due in the next 30 days.</v-card-text>
      <v-list v-else>
        <v-list-item v-for="d in due" :key="`${d.billId}-${d.dueDate}`">
          <v-list-item-title>{{ d.name }} · {{ amount(d) }}</v-list-item-title>
          <v-list-item-subtitle>
            <v-icon :icon="STATUS[d.status].icon" size="small" aria-hidden="true" />
            {{ STATUS[d.status].text }} · {{ when(d.dueDate) }}
            <template v-if="d.confirmation"> · Confirmation {{ d.confirmation }}</template>
          </v-list-item-subtitle>
          <template v-if="host.canEdit" #append>
            <v-btn
              v-if="d.canPay"
              size="small"
              variant="tonal"
              :disabled="busy"
              :aria-label="`Mark ${d.name} due ${when(d.dueDate)} as paid`"
              @click="ask(d.billId, d.name, d)"
              >Mark paid</v-btn
            >
            <template v-else-if="d.markId">
              <v-btn
                size="small"
                variant="text"
                :aria-label="`Confirmation number for ${d.name} due ${when(d.dueDate)}`"
                @click="ask(d.billId, d.name, d)"
                >{{ d.confirmation ? 'Edit number' : 'Add number' }}</v-btn
              >
              <v-btn
                v-if="d.canUndo"
                size="small"
                variant="text"
                :disabled="busy"
                :aria-label="`Undo paid for ${d.name} due ${when(d.dueDate)}`"
                @click="d.confirmation ? (undoing = d) : undo(d)"
                >Undo</v-btn
              >
            </template>
          </template>
        </v-list-item>
      </v-list>
    </v-card>

    <v-card variant="outlined" title="All bills">
      <v-card-subtitle
        >{{ formatMoney(sums.monthlyCents) }} a month · {{ formatMoney(sums.yearlyCents) }} a
        year</v-card-subtitle
      >
      <v-list>
        <v-list-item v-for="b in bills" :key="b.id">
          <v-list-item-title>{{ b.name }} · {{ amount(b) }}</v-list-item-title>
          <v-list-item-subtitle>
            {{ EVERY_LABELS[b.every] }} ·
            <template v-if="b.paused">Paused, not counted</template>
            <template v-else>next {{ when(b.nextDate) }}</template>
          </v-list-item-subtitle>
          <template #append>
            <v-btn
              icon="mdi-history"
              size="small"
              variant="text"
              :aria-label="`Payments for ${b.name}`"
              @click="showHistory(b)"
            />
            <v-btn
              v-if="host.canEdit"
              icon="mdi-pencil-outline"
              size="small"
              variant="text"
              :aria-label="`Change ${b.name}`"
              @click="edit(b)"
            />
            <v-btn
              v-if="host.canEdit"
              :icon="b.paused ? 'mdi-play' : 'mdi-pause'"
              size="small"
              variant="text"
              :disabled="busy"
              :aria-label="b.paused ? `Resume ${b.name}` : `Pause ${b.name}`"
              @click="pause(b)"
            />
            <v-btn
              v-if="host.canEdit"
              icon="mdi-delete-outline"
              size="small"
              variant="text"
              :aria-label="`Delete ${b.name}`"
              @click="removing = b"
            />
          </template>
        </v-list-item>
      </v-list>
    </v-card>
  </template>

  <v-dialog v-model="open" max-width="440">
    <v-card :title="editing ? 'Change bill' : 'Add a bill'">
      <v-card-text>
        <v-text-field v-model="name" label="What is it?" maxlength="80" />
        <v-text-field v-model="amountText" label="Amount" prefix="$" inputmode="decimal" />
        <v-checkbox v-model="varies" label="The amount changes each time" density="compact" />
        <v-select v-model="every" :items="choices" label="How often" />
        <v-text-field v-model="nextDate" label="Next date due" type="date" />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="open = false">Cancel</v-btn>
        <v-btn color="primary" :disabled="!ready" :loading="busy" @click="save">Save</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <v-dialog
    :model-value="!!history"
    max-width="480"
    scrollable
    @update:model-value="history = null"
  >
    <v-card :title="`Payments for ${history?.name ?? ''}`">
      <v-card-text>
        <v-progress-linear v-if="!payments" indeterminate />
        <p v-else-if="payments.length === 0" class="text-medium-emphasis">
          Nothing has been marked paid yet.
        </p>
        <v-list v-else class="py-0">
          <v-list-item v-for="p in payments" :key="p.markId" class="px-0">
            <v-list-item-title
              >{{ formatMoney(p.amountCents) }} · due {{ when(p.dueDate) }}</v-list-item-title
            >
            <div class="text-body-2 text-medium-emphasis">
              Marked paid {{ when(p.paidDate) }}
              <template v-if="p.confirmation"> · Confirmation {{ p.confirmation }}</template>
            </div>
            <template v-if="host.canEdit && history" #append>
              <v-btn
                size="small"
                variant="text"
                :aria-label="`Confirmation number for the payment due ${when(p.dueDate)}`"
                @click="ask(history.id, history.name, p)"
                >{{ p.confirmation ? 'Edit number' : 'Add number' }}</v-btn
              >
            </template>
          </v-list-item>
        </v-list>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="history = null">Close</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <v-dialog :model-value="!!asking" max-width="400" @update:model-value="asking = null">
    <v-card
      :title="asking?.markId ? 'Confirmation number' : `Mark ${asking?.name ?? ''} as paid`"
      :subtitle="asking ? `Due ${when(asking.dueDate)}` : ''"
    >
      <v-card-text>
        <v-text-field
          v-model="number"
          label="Confirmation number (optional)"
          maxlength="60"
          autocomplete="off"
          autofocus
          @keydown.enter="saveNumber"
        />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="asking = null">Cancel</v-btn>
        <v-btn color="primary" :loading="busy" @click="saveNumber">{{
          asking?.markId ? 'Save' : 'Mark paid'
        }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <v-dialog :model-value="!!undoing" max-width="380" @update:model-value="undoing = null">
    <v-card title="Undo this payment?">
      <v-card-text
        >Its confirmation number, {{ undoing?.confirmation }}, will be removed too.</v-card-text
      >
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="undoing = null">Keep it</v-btn>
        <v-btn color="error" @click="undoing && undo(undoing)">Undo payment</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <v-dialog :model-value="!!removing" max-width="380" @update:model-value="removing = null">
    <v-card :title="`Delete ${removing?.name ?? ''}?`">
      <v-card-text
        >This removes the bill and its paid dates. Your transactions aren't touched.</v-card-text
      >
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="removing = null">Keep it</v-btn>
        <v-btn color="error" @click="remove">Delete</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
