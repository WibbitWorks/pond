import type { CategoryView } from '@pond/shared'

export type Direction = 'in' | 'out'

/** Can a transaction going this way be given this category? */
export const categoryFits = (
  category: Pick<CategoryView, 'kind'>,
  direction: Direction | undefined,
): boolean => !(direction === 'out' && category.kind === 'income')
