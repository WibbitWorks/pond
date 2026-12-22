<script setup lang="ts">
import type { TransferSearchResult, TransferSuggestionSide } from '@pond/shared'
import { computed, ref, watch } from 'vue'
import { MoneyAmount } from '../common'
import { useAction } from '../../composables/useAction'
import { useSpaceApi } from '../../composables/useSpaceApi'

/**
 * Looks for both halves of transfers. The server links the clear ones; the rest are listed here
 * for a person to link or turn down.
 */
const open = defineModel<boolean>({ required: true })
const emit = defineEmits<{ changed: [] }>()

type Pair = TransferSearchResult['suggestions'][number]

const space = useSpaceApi()
const { busy, error, run } = useAction()
const result = ref<TransferSearchResult | null>(null)
const pairs = ref<Pair[]>([])
const linked = ref(0)
/** Includes any pairs beyond the ones listed, and goes down as they are settled. */
const toCheck = computed(() => {
  const r = result.value
  return r ? r.total - (r.suggestions.length - pairs.value.length) : 0
})

async function search() {
  const r = await run(() => space.post<TransferSearchResult>('/transfers/find', {}))
  if (!r) return
  result.value = r
  pairs.value = r.suggestions
  linked.value += r.linked
  if (r.linked) emit('changed')
}

watch(open, async (isOpen) => {
  if (!isOpen) return
  result.value = null
  pairs.value = []
  linked.value = 0
  await search()
})

const ids = (p: Pair) => ({ transactionId: p.from.id, otherTransactionId: p.to.id })
const sides = (p: Pair): TransferSuggestionSide[] => [p.from, p.to]

async function link(p: Pair) {
  const done = await run(async () => {
    await space.post('/transfers', ids(p))
    return true
  })
  if (!done) return
  linked.value++
  emit('changed')
  // Neither half can be in another pair now.
  const used = new Set([p.from.id, p.to.id])
  pairs.value = pairs.value.filter((x) => !used.has(x.from.id) && !used.has(x.to.id))
  // Settling one can leave another with only one match, or bring up pairs not yet shown.
  if (pairs.value.length === 0) await search()
}

async function dismiss(p: Pair) {
  const done = await run(async () => {
    await space.post('/transfers/dismiss', ids(p))
    return true
  })
  if (!done) return
  pairs.value = pairs.value.filter((x) => x !== p)
  if (pairs.value.length === 0) await search()
}
</script>

<template>
  <v-dialog v-model="open" :max-width="640" scrollable>
    <v-card>
      <v-card-title class="pt-4">Find transfers</v-card-title>
      <v-card-text>
        <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{
          error
        }}</v-alert>
        <v-progress-linear v-if="busy" indeterminate class="mb-3" />
        <template v-if="result">
          <p class="mb-3" role="status">
            Linked {{ linked }}.
            <template v-if="pairs.length">{{ toCheck }} to check.</template>
            <template v-else>Nothing else looks like a transfer.</template>
          </p>
          <v-card
            v-for="p in pairs"
            :key="`${p.from.id}|${p.to.id}`"
            variant="outlined"
            class="mb-3 pa-3"
          >
            <div v-for="s in sides(p)" :key="s.id" class="d-flex ga-3 flex-wrap align-center">
              <span>{{ s.date }}</span>
              <span>{{ s.accountName }}</span>
              <span class="text-medium-emphasis">{{ s.description }}</span>
              <v-spacer />
              <MoneyAmount :cents="s.amountCents" :currency="s.currency" />
            </div>
            <div class="d-flex justify-end ga-2 mt-2">
              <v-btn variant="text" size="small" :disabled="busy" @click="dismiss(p)"
                >Not a transfer</v-btn
              >
              <v-btn color="primary" size="small" :disabled="busy" @click="link(p)">Link</v-btn>
            </div>
          </v-card>
        </template>
      </v-card-text>
      <v-card-actions class="px-6 pb-4">
        <v-spacer />
        <v-btn variant="text" @click="open = false">Close</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
