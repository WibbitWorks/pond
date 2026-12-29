<script setup lang="ts">
import type {
  AccountView,
  CategoryView,
  RuleAction,
  RuleCondition,
  RuleMatch,
  RuleRunSummary,
  RuleView,
  TransactionView,
} from '@pond/shared'
import { computed, ref, watch } from 'vue'
import { api } from '../../api'
import { CategorySelect, FormDialog, MoneyAmount, MoneyInput } from '../common'
import { useAction } from '../../composables/useAction'
import { useSpaceApi } from '../../composables/useSpaceApi'
import { useSpacesStore } from '../../stores/spaces'
import type { RuleDraft } from './ruleDraft'

/**
 * Create or edit a rule. It is for all accounts unless some are picked. Its conditions must all
 * hold, or any one of them; actions all run. "Test" shows how many of the Space's recent
 * transactions it would match before anything is saved.
 */
const props = defineProps<{
  rule: RuleView | null
  /** What a new rule starts with, when it is made from a transaction. */
  draft?: RuleDraft
  /** The transaction the rule is made from: its own form saves it, so it isn't offered. */
  exceptId?: string
  accounts: AccountView[]
  categories: CategoryView[]
}>()
const open = defineModel<boolean>({ required: true })
/** Carries the rule when it has just been saved; nothing after it was applied to existing rows. */
const emit = defineEmits<{ saved: [rule?: RuleView] }>()

const space = useSpaceApi()
const spacesStore = useSpacesStore()
const { busy, error, run } = useAction()

interface CondRow {
  type: Exclude<RuleCondition['type'], 'account'>
  field: 'description' | 'payee' | 'any'
  op: 'contains' | 'starts_with' | 'equals' | 'matches'
  value: string
  min: number | null
  max: number | null
  direction: 'in' | 'out'
}
interface ActRow {
  type: RuleAction['type']
  payee: string
  categoryId: string | null
  spaceId: string | null
}
const blankCond = (): CondRow => ({
  type: 'text',
  field: 'description',
  op: 'contains',
  value: '',
  min: null,
  max: null,
  direction: 'out',
})
const blankAct = (): ActRow => ({
  type: 'set_category',
  payee: '',
  categoryId: null,
  spaceId: null,
})

const name = ref('')
const priority = ref(100)
const enabled = ref(true)
const conds = ref<CondRow[]>([blankCond()])
const match = ref<RuleMatch>('all')
/** Empty means every account. */
const accountIds = ref<string[]>([])
const acts = ref<ActRow[]>([blankAct()])
const test = ref<{ examined: number; matched: number; samples: TransactionView[] } | null>(null)

const condTypes = [
  { title: 'Text', value: 'text' },
  { title: 'Amount', value: 'amount' },
  { title: 'Money direction', value: 'direction' },
]
const fields = [
  { title: 'Description', value: 'description' },
  { title: 'Payee', value: 'payee' },
  { title: 'Description or payee', value: 'any' },
]
const ops = [
  { title: 'contains', value: 'contains' },
  { title: 'starts with', value: 'starts_with' },
  { title: 'is exactly', value: 'equals' },
  { title: 'matches pattern (* and ?)', value: 'matches' },
]
const actTypes = [
  { title: 'Set category', value: 'set_category' },
  { title: 'Set payee', value: 'set_payee' },
  { title: 'Move to another Space', value: 'move_to_space' },
  { title: 'Mark reimbursable', value: 'mark_reimbursable' },
  { title: 'Link as transfer', value: 'link_transfer' },
]
const editableSpaces = computed(() =>
  spacesStore.spaces
    .filter((s) => s.role === 'owner' || s.role === 'editor')
    .map((s) => ({ title: s.name, value: s.id })),
)

// Categories of other Spaces (for a "move to Space" rule), loaded on demand.
const otherCats = ref<Record<string, CategoryView[]>>({})
async function loadCats(spaceId: string | null) {
  if (!spaceId || spaceId === space.spaceId.value || otherCats.value[spaceId]) return
  const r = await api<{ categories: CategoryView[] }>(`/api/spaces/${spaceId}/categories`)
  otherCats.value = { ...otherCats.value, [spaceId]: r.categories }
}
/** Categories a set_category action may pick: those of the Space the money ends up in. */
const targetSpaceId = computed(
  () => acts.value.find((a) => a.type === 'move_to_space')?.spaceId ?? space.spaceId.value,
)
const targetCategories = computed(() =>
  targetSpaceId.value === space.spaceId.value
    ? props.categories
    : (otherCats.value[targetSpaceId.value ?? ''] ?? []),
)

watch(open, async (isOpen) => {
  if (!isOpen) return
  error.value = ''
  test.value = null
  const r = props.rule
  const start = r ?? props.draft
  if (!start) {
    name.value = ''
    priority.value = 100
    enabled.value = true
    conds.value = [blankCond()]
    match.value = 'all'
    accountIds.value = []
    acts.value = [blankAct()]
    return
  }
  name.value = start.name
  priority.value = r?.priority ?? 100
  enabled.value = r?.enabled ?? true
  match.value = r?.match ?? 'all'
  accountIds.value = start.conditions.flatMap((c) => (c.type === 'account' ? [c.accountId] : []))
  conds.value = start.conditions.flatMap((c) =>
    c.type === 'account'
      ? []
      : [
          {
            ...blankCond(),
            type: c.type,
            ...(c.type === 'text' ? { field: c.field, op: c.op, value: c.value } : {}),
            ...(c.type === 'amount' ? { min: c.minCents ?? null, max: c.maxCents ?? null } : {}),
            ...(c.type === 'direction' ? { direction: c.direction } : {}),
          },
        ],
  )
  acts.value = start.actions.map((a) => ({
    ...blankAct(),
    type: a.type,
    ...(a.type === 'set_payee' ? { payee: a.payee } : {}),
    ...(a.type === 'set_category' ? { categoryId: a.categoryId } : {}),
    ...(a.type === 'move_to_space' ? { spaceId: a.spaceId } : {}),
  }))
  if (acts.value.length === 0) acts.value = [blankAct()]
  await loadCats(targetSpaceId.value)
  // Show straight away how much a suggested rule would catch.
  if (!r) await runTest()
})

function toCondition(c: CondRow): RuleCondition | null {
  switch (c.type) {
    case 'text':
      return c.value.trim()
        ? { type: 'text', field: c.field, op: c.op, value: c.value.trim() }
        : null
    case 'amount':
      if (c.min === null && c.max === null) return null
      return {
        type: 'amount',
        ...(c.min !== null ? { minCents: c.min } : {}),
        ...(c.max !== null ? { maxCents: c.max } : {}),
      }
    case 'direction':
      return { type: 'direction', direction: c.direction }
  }
}
function toAction(a: ActRow): RuleAction | null {
  switch (a.type) {
    case 'set_payee':
      return a.payee.trim() ? { type: 'set_payee', payee: a.payee.trim() } : null
    case 'set_category':
      return a.categoryId ? { type: 'set_category', categoryId: a.categoryId } : null
    case 'move_to_space':
      return a.spaceId ? { type: 'move_to_space', spaceId: a.spaceId } : null
    default:
      return { type: a.type } as RuleAction
  }
}
const builtConds = computed(() => conds.value.map(toCondition))
const builtActs = computed(() => acts.value.map(toAction))
/** The accounts and the other conditions, as they are sent. */
const allConds = computed(() => [
  ...accountIds.value.map((accountId): RuleCondition => ({ type: 'account', accountId })),
  ...builtConds.value,
])
/** With fewer than two conditions there is nothing to choose between. */
const sentMatch = computed<RuleMatch>(() => (conds.value.length > 1 ? match.value : 'all'))
const testable = computed(
  () => allConds.value.length > 0 && allConds.value.every((c) => c !== null),
)
const valid = computed(
  () =>
    name.value.trim() !== '' &&
    testable.value &&
    builtActs.value.length > 0 &&
    builtActs.value.every((a) => a !== null),
)

async function runTest() {
  if (!testable.value) return
  const r = await run(() =>
    space.post<{ examined: number; matched: number; samples: TransactionView[] }>(
      '/rules/preview',
      { match: sentMatch.value, conditions: allConds.value },
    ),
  )
  if (r) test.value = r
}

async function save() {
  const body = {
    name: name.value.trim(),
    priority: priority.value,
    enabled: enabled.value,
    match: sentMatch.value,
    conditions: allConds.value,
    actions: builtActs.value,
  }
  const saved = await run(() =>
    props.rule
      ? space.patch<{ rule: RuleView }>(`/rules/${props.rule.id}`, body)
      : space.post<{ rule: RuleView }>('/rules', body),
  )
  if (!saved) return
  open.value = false
  emit('saved', saved.rule)
  await offerExisting(saved.rule.id)
}

// The second step: apply the saved rule to transactions that were already there.
const except = () => (props.exceptId ? `?except=${encodeURIComponent(props.exceptId)}` : '')
const offer = ref<{ ruleId: string; count: number; changed: number | null } | null>(null)

async function offerExisting(ruleId: string) {
  const r = await run(() => space.get<{ count: number }>(`/rules/${ruleId}/existing${except()}`))
  if (r?.count) offer.value = { ruleId, count: r.count, changed: null }
}

async function applyExisting() {
  const o = offer.value!
  const r = await run(() =>
    space.post<{ summary: RuleRunSummary }>(`/rules/${o.ruleId}/run${except()}`, {}),
  )
  if (!r) return
  offer.value = { ...o, changed: r.summary.changed }
  emit('saved')
}
const amountOf = (t: TransactionView) => (t.kind === 'full' ? t.amountCents : 0)
</script>

<template>
  <FormDialog
    v-model="open"
    :title="rule ? 'Edit rule' : 'Add rule'"
    :busy="busy"
    :error="error"
    :submit-disabled="!valid"
    :max-width="760"
    @submit="save"
  >
    <div class="d-flex ga-3 flex-wrap">
      <v-text-field v-model="name" label="Rule name" style="min-width: 240px; flex: 2" autofocus />
      <v-text-field
        v-model.number="priority"
        label="Priority"
        type="number"
        hint="Lower numbers run first"
        persistent-hint
        style="max-width: 160px"
      />
    </div>
    <v-switch
      v-model="enabled"
      label="Enabled"
      color="secondary"
      hide-details
      density="compact"
      class="mb-2"
    />

    <v-select
      v-model="accountIds"
      :items="accounts.map((a) => ({ title: a.name, value: a.id }))"
      label="Accounts"
      placeholder="All accounts"
      persistent-placeholder
      multiple
      chips
      closable-chips
      density="compact"
    />

    <div class="d-flex align-center flex-wrap ga-3 mt-2 mb-2">
      <span class="text-subtitle-1">
        {{
          conds.length > 1
            ? 'When a new transaction matches'
            : 'When a new transaction matches this'
        }}
      </span>
      <v-btn-toggle
        v-if="conds.length > 1"
        v-model="match"
        mandatory
        divided
        density="compact"
        color="primary"
        aria-label="How many conditions must match"
      >
        <v-btn value="all">All of these</v-btn>
        <v-btn value="any">Any of these</v-btn>
      </v-btn-toggle>
    </div>
    <div v-for="(c, i) in conds" :key="i" class="d-flex ga-2 align-start flex-wrap">
      <v-select
        v-model="c.type"
        :items="condTypes"
        label="Condition"
        density="compact"
        style="min-width: 150px; flex: 1"
      />
      <template v-if="c.type === 'text'">
        <v-select
          v-model="c.field"
          :items="fields"
          label="Look at"
          density="compact"
          style="min-width: 160px; flex: 1.2"
        />
        <v-select
          v-model="c.op"
          :items="ops"
          label="Test"
          density="compact"
          style="min-width: 170px; flex: 1.2"
        />
        <v-text-field
          v-model="c.value"
          label="Text"
          density="compact"
          style="min-width: 160px; flex: 1.5"
        />
      </template>
      <template v-else-if="c.type === 'amount'">
        <MoneyInput
          v-model="c.min"
          label="At least"
          :allow-negative="false"
          style="min-width: 140px; flex: 1"
        />
        <MoneyInput
          v-model="c.max"
          label="At most"
          :allow-negative="false"
          style="min-width: 140px; flex: 1"
        />
      </template>
      <v-btn-toggle
        v-else
        v-model="c.direction"
        mandatory
        divided
        density="comfortable"
        color="primary"
        class="mb-5"
        aria-label="Direction"
      >
        <v-btn value="out">Money out</v-btn>
        <v-btn value="in">Money in</v-btn>
      </v-btn-toggle>
      <v-btn
        icon="mdi-close"
        variant="text"
        aria-label="Remove condition"
        :disabled="conds.length <= 1 && accountIds.length === 0"
        @click="conds.splice(i, 1)"
      />
    </div>
    <div class="d-flex align-center ga-3 mb-2">
      <v-btn variant="text" size="small" prepend-icon="mdi-plus" @click="conds.push(blankCond())"
        >Add condition</v-btn
      >
      <v-btn
        variant="text"
        size="small"
        prepend-icon="mdi-flask-outline"
        :disabled="!testable"
        @click="runTest"
        >Test on recent transactions</v-btn
      >
    </div>
    <v-alert v-if="test" type="info" variant="tonal" density="compact" class="mb-3" role="status">
      Would match {{ test.matched }} of {{ test.examined }} recent transactions.
      <ul v-if="test.samples.length" class="mt-1 pl-4">
        <li v-for="s in test.samples.slice(0, 5)" :key="s.id">
          {{ s.date }} · {{ s.descriptionRaw }} · <MoneyAmount :cents="amountOf(s)" plain />
        </li>
      </ul>
    </v-alert>

    <div class="text-subtitle-1 mt-2 mb-1">Do this</div>
    <div v-for="(a, i) in acts" :key="i" class="d-flex ga-2 align-start flex-wrap">
      <v-select
        v-model="a.type"
        :items="actTypes"
        label="Action"
        density="compact"
        style="min-width: 200px; flex: 1"
      />
      <v-text-field
        v-if="a.type === 'set_payee'"
        v-model="a.payee"
        label="Payee"
        density="compact"
        style="min-width: 200px; flex: 2"
      />
      <CategorySelect
        v-else-if="a.type === 'set_category'"
        v-model="a.categoryId"
        :categories="targetCategories"
        density="compact"
        style="min-width: 200px; flex: 2"
      />
      <v-select
        v-else-if="a.type === 'move_to_space'"
        v-model="a.spaceId"
        :items="editableSpaces"
        label="Space"
        density="compact"
        style="min-width: 200px; flex: 2"
        @update:model-value="loadCats"
      />
      <span v-else class="text-body-2 text-medium-emphasis align-self-center" style="flex: 2">
        {{
          a.type === 'link_transfer'
            ? 'Links to the one matching opposite transaction on another account'
            : 'Marks the split as reimbursable'
        }}
      </span>
      <v-btn
        icon="mdi-close"
        variant="text"
        aria-label="Remove action"
        :disabled="acts.length <= 1"
        @click="acts.splice(i, 1)"
      />
    </div>
    <v-btn variant="text" size="small" prepend-icon="mdi-plus" @click="acts.push(blankAct())"
      >Add action</v-btn
    >
    <p class="text-caption text-medium-emphasis mt-3">
      Rules run on new transactions, and never on ones you have edited. After saving you can also
      apply a rule to matching ones you already have. When several rules want the same change, the
      one with the lowest priority number wins.
    </p>
  </FormDialog>

  <v-dialog :model-value="offer !== null" :max-width="480" @update:model-value="offer = null">
    <v-card v-if="offer">
      <v-card-title class="pt-4">Rule saved</v-card-title>
      <v-card-text>
        <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{
          error
        }}</v-alert>
        <p v-if="offer.changed === null">
          It also matches {{ offer.count }} uncategorized
          {{ offer.count === 1 ? 'transaction' : 'transactions' }} you already have. Apply it now?
        </p>
        <p v-else role="status">
          Updated {{ offer.changed }} {{ offer.changed === 1 ? 'transaction' : 'transactions' }}.
        </p>
      </v-card-text>
      <v-card-actions class="px-6 pb-4">
        <v-spacer />
        <template v-if="offer.changed === null">
          <v-btn variant="text" :disabled="busy" @click="offer = null">Not now</v-btn>
          <v-btn color="primary" :loading="busy" @click="applyExisting">Apply</v-btn>
        </template>
        <v-btn v-else variant="text" @click="offer = null">Close</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
