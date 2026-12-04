<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppShell from './layouts/AppShell.vue'
import AuthLayout from './layouts/AuthLayout.vue'

const route = useRoute()
const router = useRouter()
// Don't render a layout until the first navigation (and its auth guard) has resolved.
const ready = ref(false)
// That guard asks Pond who is signed in. If Pond can't be reached, say so instead of staying blank.
const unreachable = ref(false)
router.isReady().then(
  () => (ready.value = true),
  () => (unreachable.value = true),
)
const reload = () => window.location.reload()
</script>

<template>
  <v-app>
    <v-main v-if="unreachable">
      <v-container class="pa-6" style="max-width: 520px">
        <v-alert type="warning" variant="tonal" class="mb-4">
          <strong>Can't reach Pond.</strong>
          <p class="mt-1">It may be restarting. Wait a moment, then try again.</p>
        </v-alert>
        <v-btn color="primary" prepend-icon="mdi-refresh" @click="reload">Try again</v-btn>
      </v-container>
    </v-main>
    <template v-else-if="ready">
      <AuthLayout v-if="route.meta.layout === 'auth'">
        <router-view />
      </AuthLayout>
      <AppShell v-else />
    </template>
  </v-app>
</template>
