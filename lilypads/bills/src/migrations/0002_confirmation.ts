import { defineMigration } from '@pond/sdk'

/** The confirmation number someone was given when paying. Optional. */
export default defineMigration('0002_confirmation', (m) => {
  m.addColumn('marks', 'confirmation', { type: 'text', nullable: true })
})
