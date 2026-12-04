import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const serverDir = fileURLToPath(new URL('..', import.meta.url))
const notices = fs.readFileSync(path.join(serverDir, '../../deploy/THIRD_PARTY_NOTICES.md'), 'utf8')
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'))

/** Where Node would find a package asked for from `dir`, or null if it isn't installed. */
function find(name: string, dir: string): string | null {
  for (let at = dir; ; at = path.dirname(at)) {
    const candidate = path.join(at, 'node_modules', name)
    if (fs.existsSync(path.join(candidate, 'package.json'))) return fs.realpathSync(candidate)
    if (at === path.dirname(at)) return null
  }
}

/** Every package the server needs to run (what the production image installs), not Pond's own. */
function productionPackages(): { name: string; license: string; dir: string }[] {
  const seen = new Set<string>()
  const out: { name: string; license: string; dir: string }[] = []
  const walk = (dir: string) => {
    if (seen.has(dir)) return
    seen.add(dir)
    const pkg = readJson(path.join(dir, 'package.json'))
    if (!pkg.name.startsWith('@pond/'))
      out.push({ name: pkg.name, license: String(pkg.license), dir })
    for (const name of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
      const next = find(name, dir)
      if (next) walk(next) // an optional package for another kind of computer isn't installed
    }
  }
  walk(path.resolve(serverDir))
  return out
}

describe('licences of the packages the server ships', () => {
  const packages = productionPackages()

  /**
   * Function: the licence each production package declares
   * Inputs:   every package reachable from the server's dependencies
   * Expected: each is MIT, ISC, BSD or Apache-2.0, which may be combined with AGPL-3.0
   */
  it('are all compatible with AGPL-3.0', () => {
    const allowed = ['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Apache-2.0']
    expect(packages.length).toBeGreaterThan(50)
    expect(
      packages.filter((p) => !allowed.includes(p.license)).map((p) => `${p.name}: ${p.license}`),
    ).toEqual([])
  })

  /**
   * Function: deploy/THIRD_PARTY_NOTICES.md
   * Inputs:   the same packages
   * Expected: each carries its own licence file or is named in the notices
   */
  it('each carry a licence file or are named in the notices', () => {
    const covered = (name: string) =>
      notices.includes(`### ${name}`) ||
      (name.startsWith('@esbuild/') && notices.includes('### @esbuild/'))
    const missing = packages.filter(
      (p) => !fs.readdirSync(p.dir).some((f) => /^(licen[sc]e|copying)/i.test(f)),
    )
    expect(missing.map((p) => p.name).filter((name) => !covered(name))).toEqual([])
  })
})
