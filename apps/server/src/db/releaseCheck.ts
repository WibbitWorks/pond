import { pathToFileURL } from 'node:url'
import { SCHEMA_FIXTURES } from './fixtures.js'
import { openDb, runMigrations, schemaVersion } from './index.js'
import { latestSchemaVersion, migrateToVersion } from './migrationTesting.js'

/**
 * Part of the release gate (docs/ship-design.md): run inside the built image, so it also proves
 * the native SQLite add-on loads on this architecture. For every earlier schema version it builds
 * a database as that release left it, adds sample data, upgrades it with the shipped migrations
 * and checks the data survived. Returns one line per version; throws on the first failure.
 */
export function upgradeEveryVersion(): string[] {
  const lines: string[] = []
  for (const fixture of SCHEMA_FIXTURES) {
    const h = openDb(':memory:')
    try {
      migrateToVersion(h, fixture.version)
      fixture.seed(h.sqlite)
      runMigrations(h)
      if (schemaVersion(h) !== latestSchemaVersion())
        throw new Error(`stopped at schema ${schemaVersion(h)}`)
      fixture.verify(h.sqlite)
      lines.push(`schema ${fixture.version} -> ${latestSchemaVersion()}: ok`)
    } catch (e) {
      throw new Error(`upgrade from schema ${fixture.version} failed: ${(e as Error).message}`, {
        cause: e,
      })
    } finally {
      h.close()
    }
  }
  return lines
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    for (const line of upgradeEveryVersion()) console.log(line)
  } catch (e) {
    console.error((e as Error).message)
    process.exit(1)
  }
}
