import { definePadClient, type PadClientModule } from '@pond/sdk/client'
import BillsPage from './BillsPage.vue'

/** The web side of the Bills pad: one page. */
const module: PadClientModule = {
  id: 'bills',
  client: definePadClient({
    sidebar: [{ title: 'Bills', icon: 'mdi-calendar-clock-outline', path: 'bills' }],
    pages: [{ path: 'bills', component: BillsPage }],
  }),
}
export default module
