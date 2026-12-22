<script setup lang="ts">
import type { CategoryView } from '@pond/shared'
import { computed } from 'vue'
import { categoryFits, type Direction } from './categoryFits'

/**
 * The category box: type to search, listed A to Z. With a `direction` it offers only what fits:
 * money out has no income categories. Money in keeps expense ones, since a refund is money in
 * under an expense category. When income and expense categories are both offered, they are listed
 * under headings. The category already chosen is always listed.
 */
const props = defineProps<{ categories: CategoryView[]; direction?: Direction }>()
const model = defineModel<string | null>({ required: true })

const groups = [
  { kind: 'income', title: 'Money in' },
  { kind: 'expense', title: 'Money out' },
  { kind: 'transfer', title: 'Transfer' },
] as const

interface Item {
  title: string
  value?: string
  type?: 'subheader'
}

const items = computed<Item[]>(() => {
  const offered = props.categories
    .filter((c) => c.id === model.value || categoryFits(c, props.direction))
    .sort((a, b) => a.name.localeCompare(b.name))
  const option = (c: CategoryView): Item => ({ title: c.name, value: c.id })
  // Money out has one kind to speak of, so headings would only add noise there.
  const grouped = props.direction !== 'out' && offered.some((c) => c.kind === 'income')
  if (!grouped) return offered.map(option)
  return groups.flatMap(({ kind, title }) => {
    const members = offered.filter((c) => c.kind === kind)
    return members.length ? [{ type: 'subheader' as const, title }, ...members.map(option)] : []
  })
})
</script>

<template>
  <v-autocomplete
    v-model="model"
    :items="items"
    label="Category"
    no-data-text="No category matches."
    auto-select-first
  />
</template>
