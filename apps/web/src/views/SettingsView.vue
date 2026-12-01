<script setup lang="ts">
import { computed, onMounted } from 'vue'
import ActivityLogPanel from '../components/audit/ActivityLogPanel.vue'
import BackupsPanel from '../components/backups/BackupsPanel.vue'
import SimpleFinPanel from '../components/connections/SimpleFinPanel.vue'
import PadsAdminPanel from '../components/pads/PadsAdminPanel.vue'
import PadsSpacePanel from '../components/pads/PadsSpacePanel.vue'
import PasswordPanel from '../components/spaces/PasswordPanel.vue'
import SpacesPanel from '../components/spaces/SpacesPanel.vue'
import UsersPanel from '../components/spaces/UsersPanel.vue'
import { useAuthStore } from '../stores/auth'
import { useSpacesStore } from '../stores/spaces'

const auth = useAuthStore()
const spaces = useSpacesStore()
const canManageSpace = computed(() => spaces.active?.role === 'owner')

onMounted(async () => {
  if (!spaces.spaces.length) await spaces.load()
})
</script>

<template>
  <h1 class="text-h5 mb-4">Settings</h1>

  <SpacesPanel />

  <template v-if="auth.user?.isAdmin">
    <v-divider class="my-6" />
    <UsersPanel />

    <v-divider class="my-6" />
    <SimpleFinPanel />

    <v-divider class="my-6" />
    <PadsAdminPanel />

    <v-divider class="my-6" />
    <BackupsPanel />

    <v-divider class="my-6" />
    <ActivityLogPanel />
  </template>

  <template v-if="canManageSpace && spaces.active">
    <v-divider class="my-6" />
    <PadsSpacePanel :key="spaces.active.id" />
  </template>

  <v-divider class="my-6" />
  <PasswordPanel />
</template>
