<script setup lang="ts">
import type { UpdateStatus } from '@pond/shared'
import { onMounted, ref } from 'vue'
import { api } from '../../api'

/** For admins: "Pond 1.2.0 is available" with a link. Pond never updates itself. */
const update = ref<UpdateStatus | null>(null)

onMounted(async () => {
  try {
    update.value = await api<UpdateStatus>('/api/update')
  } catch {
    // A notice that cannot load is not worth interrupting anyone for.
  }
})
</script>

<template>
  <v-alert v-if="update?.available" type="info" class="mb-4" data-test="update-notice">
    Pond {{ update.latest }} is available. You are running {{ update.current }}.
    <a
      :href="update.notesUrl ?? undefined"
      target="_blank"
      rel="noopener noreferrer"
      class="banner-link"
    >
      See what's new
    </a>
  </v-alert>
</template>

<style scoped>
.banner-link {
  color: inherit;
}
</style>
