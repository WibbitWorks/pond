import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { whenSessionEnds } from './api'
import { sessionEndHandler } from './composables/sessionEnd'
import router from './router'
import vuetify from './plugins/vuetify'
import { useAuthStore } from './stores/auth'

const pinia = createPinia()
whenSessionEnds(
  sessionEndHandler({
    signedIn: () => useAuthStore(pinia).isAuthenticated,
    currentPath: () => router.currentRoute.value.fullPath,
    go: (url) => window.location.assign(url),
  }),
)

createApp(App).use(pinia).use(router).use(vuetify).mount('#app')
