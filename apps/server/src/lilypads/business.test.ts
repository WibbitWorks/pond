import { padModule as businessPad } from '@pond/lilypad-business'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { PASSWORD, bootstrapAdmin, createUser, makeEnv } from '../testing/harness'

/**
 * The real Business pad on the real host: real sessions, Space roles, the password re-check and
 * the scoped core view (in-memory fakes instead of a database and disk). Names and IDs are made up.
 */
async function world() {
  const env = makeEnv({ pads: [businessPad] })
  const admin = await bootstrapAdmin(env)
  const olga = await createUser(env, admin, 'olga', '10.3.0.1')
  const ed = await createUser(env, admin, 'eddie', '10.3.0.2')
  const space = async (name: string, type: 'business' | 'personal') =>
    (await admin.client.post('/api/spaces', { name, type, ownerUserId: olga.id })).body.space
      .id as string
  const biz = await space('Example Goods', 'business')
  const home = await space('Home', 'personal')
  await olga.client.put(`/api/spaces/${biz}/members/${ed.id}`, { role: 'editor' })
  const installed = await admin.client.post('/api/lilypads/business/install', {
    permissions: ['transactions:read', 'secrets:use', 'files:store'],
  })
  expect(installed.body.pad).toMatchObject({ state: 'running', problem: null })
  await olga.client.put(`/api/spaces/${biz}/pads/business/enabled`, { enabled: true })
  const url = (path: string) => `/api/spaces/${biz}/lilypads/business${path}`
  return { env, admin, olga, ed, biz, home, url }
}

describe('the Business pad on Pond', () => {
  /**
   * Function: enabling the pad
   * Inputs:   the owner turns it on for a personal Space
   * Expected: refused, because it is for business Spaces only
   */
  it('is only offered to business Spaces', async () => {
    const w = await world()
    const r = await w.olga.client.put(`/api/spaces/${w.home}/pads/business/enabled`, {
      enabled: true,
    })
    expect(r.body.error).toBe('space_type_not_supported')
  })

  /**
   * Function: roles and the tax ID reveal through real middleware
   * Inputs:   an editor and the owner; a made-up tax ID; the reveal 6 minutes after signing in,
   *           then after the password is entered again
   * Expected: the editor sees reports but not people or the reveal; the owner gets
   *           reauth_required, then the ID; it is stored encrypted and is in no audit entry; the reveal's entry
   *           names the owner as the person who asked
   */
  it('guards private details', async () => {
    const w = await world()
    const added = await w.olga.client.post(w.url('/people'), {
      firstName: 'Pat',
      lastName: 'Sample',
      relationship: 'employee',
      email: null,
      phone: null,
      address: null,
      startDate: null,
      endDate: null,
      taxId: '000-12-3456',
    })
    const id = added.body.person.id
    expect(added.body.person.taxIdMasked).toBe('•••••3456')
    const reports = w.url('/reports/profit-loss?from=2030-01-01&to=2030-12-31')
    expect((await w.ed.client.get(reports)).status).toBe(200)
    expect((await w.ed.client.get(w.url('/people'))).status).toBe(403)
    expect((await w.ed.client.get(w.url(`/people/${id}/tax-id`))).status).toBe(403)

    w.env.advance(6 * 60_000)
    const reveal = () => w.olga.client.get(w.url(`/people/${id}/tax-id`))
    expect((await reveal()).body.error).toBe('reauth_required')
    await w.olga.client.post('/api/auth/reauth', { password: PASSWORD })
    expect((await reveal()).body).toEqual({ taxId: '000-12-3456' })

    const audit = JSON.stringify(w.env.ctx.repos.audit.list({ limit: 200 }))
    expect(audit).toContain('lilypad.business.taxid.revealed')
    expect(audit).toContain('lilypad.reauth_access')
    // The entry the pad records also says which signed-in person asked (added by the host)
    const revealed = w.env.ctx.repos.audit
      .list({ limit: 200 })
      .find((e) => e.action === 'lilypad.business.taxid.revealed')
    expect(revealed?.meta).toMatchObject({ byUserId: w.olga.id })
    expect(audit).not.toContain('000-12-3456')
  })

  /**
   * Function: tax ID reveal routes across Spaces and for people with no role
   * Inputs:   the owner of two business Spaces; a person and a profile ID in the first; the
   *           first Space's person ID asked for through the second; a signed-in user who is not a
   *           member; an administrator before the password re-check; and a tax ID that fails the
   *           format check
   * Expected: the second Space can't reach the first Space's person (404) and its own profile
   *           holds nothing (404); the non-member gets 404 even after the re-check; the
   *           administrator gets reauth_required; the reveal's answer says "no-store"; the error
   *           for the bad ID never repeats what was typed
   */
  it('keeps the tax ID reveal inside its own Space', async () => {
    const w = await world()
    const second = (
      await w.admin.client.post('/api/spaces', {
        name: 'Second Goods',
        type: 'business',
        ownerUserId: w.olga.id,
      })
    ).body.space.id as string
    await w.olga.client.put(`/api/spaces/${second}/pads/business/enabled`, { enabled: true })
    const person = {
      firstName: 'Pat',
      lastName: 'Sample',
      relationship: 'employee',
      email: null,
      phone: null,
      address: null,
      startDate: null,
      endDate: null,
    }
    const id = (await w.olga.client.post(w.url('/people'), { ...person, taxId: '000-12-3456' }))
      .body.person.id
    await w.olga.client.put(w.url('/profile'), {
      legalName: 'Example Goods LLC',
      businessType: null,
      address: null,
      phone: null,
      taxYearStartMonth: 1,
      taxId: '98-7654321',
    })
    await w.olga.client.post('/api/auth/reauth', { password: PASSWORD })

    const other = (path: string) => `/api/spaces/${second}/lilypads/business${path}`
    expect((await w.olga.client.get(other(`/people/${id}/tax-id`))).status).toBe(404)
    expect((await w.olga.client.get(other('/profile/tax-id'))).status).toBe(404)
    const stranger = await createUser(w.env, w.admin, 'stranger', '10.3.0.3')
    await stranger.client.post('/api/auth/reauth', { password: PASSWORD })
    expect((await stranger.client.get(w.url(`/people/${id}/tax-id`))).status).toBe(404)
    expect((await stranger.client.get(w.url('/profile/tax-id'))).status).toBe(404)
    // Administrators act as owners in every Space (business-pad-design.md, decision 2): they
    // too need the password re-check, and the reveal is audited.
    expect((await w.admin.client.get(w.url(`/people/${id}/tax-id`))).body.error).toBe(
      'reauth_required',
    )

    const shown = await w.olga.client.get(w.url('/profile/tax-id'))
    expect(shown.body).toEqual({ taxId: '98-7654321' })
    expect(shown.headers['cache-control']).toContain('no-store')

    const bad = await w.olga.client.post(w.url('/people'), { ...person, taxId: '!!SECRET!!' })
    expect(bad.status).toBe(400)
    expect(JSON.stringify(bad.body)).not.toContain('SECRET')
  })

  /**
   * Function: the documents routes (upload, list, download) through the real host
   * Inputs:   the owner uploads a pretend W-4 (a PDF) for a person; an editor tries to list,
   *           upload and download; the owner uploads an HTML page named "w4.pdf", a file for a
   *           person who doesn't exist, and a person's ID from another Space; the owner of a
   *           second Space asks for the first Space's document; a file named with a
   *           direction-changing character; a download 6 minutes after sign-in
   * Expected: the owner's upload works; the stored name is cleaned and given an honest ending;
   *           the download needs the password re-check, then arrives as an attachment with
   *           nosniff and no-store;
   *           the editor gets 403 on all three; the HTML page is refused (415) whatever its name;
   *           the missing and other-Space person are 404 and leave no file behind; the second
   *           Space can't reach the document (404); every stored file is accounted for
   */
  it('keeps documents to owners, judges files by contents and stays inside the Space', async () => {
    const w = await world()
    const PDF = Buffer.from('%PDF-1.7 a pretend W-4 for Pat Sample')
    const send = (
      who: { client: { jar: Map<string, string> } },
      space: string,
      query: string,
      bytes: Buffer,
    ) => {
      const cookie = [...who.client.jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ')
      return request(w.env.app)
        .post(`/api/spaces/${space}/lilypads/business/documents?${query}`)
        .set('Content-Type', 'application/octet-stream')
        .set('Cookie', cookie)
        .set('x-csrf-token', who.client.jar.get('pond_csrf') ?? '')
        .send(bytes)
    }
    const person = {
      firstName: 'Pat',
      lastName: 'Sample',
      relationship: 'employee',
      email: null,
      phone: null,
      address: null,
      startDate: null,
      endDate: null,
    }
    const personId = (await w.olga.client.post(w.url('/people'), person)).body.person.id
    const made = await send(
      w.olga,
      w.biz,
      `filename=w4.pdf&type=tax_form&personId=${personId}`,
      PDF,
    )
    expect(made.status, JSON.stringify(made.body)).toBe(200)
    const docId = made.body.id as string
    expect(w.env.files.keys()).toHaveLength(1)

    // The name is cleaned when stored: direction-changing characters go, the ending is honest
    const listed = (await w.olga.client.get(w.url('/documents'))).body.documents
    expect(listed[0].filename).toBe('w4.pdf')
    const odd = await send(
      w.olga,
      w.biz,
      'filename=' + encodeURIComponent('inv\u202Eoice') + '&type=other',
      PDF,
    )
    const names = (await w.olga.client.get(w.url('/documents'))).body.documents.map(
      (d: { filename: string }) => d.filename,
    )
    expect(odd.status).toBe(200)
    expect(names).toContain('invoice.pdf')
    await w.olga.client.delete(w.url(`/documents/${odd.body.id}`))

    // Downloading needs the password re-check, like a typed tax ID
    w.env.advance(6 * 60_000)
    const first = await w.olga.client.get(w.url(`/documents/${docId}/download`))
    expect(first.body.error).toBe('reauth_required')
    await w.olga.client.post('/api/auth/reauth', { password: PASSWORD })
    const download = await w.olga.client.get(w.url(`/documents/${docId}/download`))
    expect(download.status).toBe(200)
    expect(String(download.headers['content-disposition'])).toContain('attachment')
    expect(download.headers['x-content-type-options']).toBe('nosniff')
    expect(download.headers['cache-control']).toContain('no-store')

    expect((await w.ed.client.get(w.url('/documents'))).status).toBe(403)
    expect((await w.ed.client.get(w.url(`/documents/${docId}/download`))).status).toBe(403)
    expect((await send(w.ed, w.biz, 'filename=x.pdf&type=other', PDF)).status).toBe(403)

    const html = Buffer.from('<html><script>alert(1)</script></html>')
    expect((await send(w.olga, w.biz, 'filename=w4.pdf&type=tax_form', html)).status).toBe(415)
    expect(
      (await send(w.olga, w.biz, 'filename=a.pdf&type=other&personId=nobody', PDF)).status,
    ).toBe(404)

    const second = (
      await w.admin.client.post('/api/spaces', {
        name: 'Second Goods',
        type: 'business',
        ownerUserId: w.olga.id,
      })
    ).body.space.id as string
    await w.olga.client.put(`/api/spaces/${second}/pads/business/enabled`, { enabled: true })
    const elsewhere = await send(
      w.olga,
      second,
      `filename=a.pdf&type=other&personId=${personId}`,
      PDF,
    )
    expect(elsewhere.status).toBe(404)
    const reach = await w.olga.client.get(
      `/api/spaces/${second}/lilypads/business/documents/${docId}/download`,
    )
    expect(reach.status).toBe(404)
    expect(w.env.files.keys()).toHaveLength(1) // nothing left behind by the refused uploads
  })

  /**
   * Function: reports and export from real core data
   * Inputs:   a business account with a sale and a supplies purchase, plus a transfer between two
   *           accounts linked as a transfer
   * Expected: profit and loss counts the sale and the purchase only; the export lists all four and
   *           labels both sides of the transfer
   */
  it('reports on the Space’s own splits and labels linked transfers', async () => {
    const w = await world()
    const api = `/api/spaces/${w.biz}`
    const account = async (name: string) =>
      (await w.olga.client.post(`${api}/accounts`, { name, type: 'checking' })).body.account.id
    const [a, b] = [await account('Operating'), await account('Reserve')]
    const categories = (await w.olga.client.get(`${api}/categories`)).body.categories
    const category = (name: string) =>
      categories.find((c: { name: string }) => c.name === name).id as string
    const txn = async (
      accountId: string,
      amountCents: number,
      description: string,
      categoryId: string | null,
    ) =>
      (
        await w.olga.client.post(`${api}/transactions`, {
          accountId,
          date: '2030-03-01',
          amountCents,
          description,
          splits: [{ spaceId: w.biz, categoryId, amountCents }],
        })
      ).body.transaction.id as string
    await txn(a, 100000, 'Sale', category('Gross Receipts / Sales'))
    await txn(a, -2500, 'Paper', category('Supplies'))
    const out = await txn(a, -40000, 'To reserve', null)
    const into = await txn(b, 40000, 'From operating', null)
    const linked = await w.olga.client.post(`${api}/transfers`, {
      transactionId: out,
      otherTransactionId: into,
    })
    expect(linked.status, JSON.stringify(linked.body)).toBeLessThan(300)

    const range = 'from=2030-01-01&to=2030-12-31'
    const pl = (await w.olga.client.get(w.url(`/reports/profit-loss?${range}`))).body
    expect(pl.totals).toEqual({ incomeCents: 100000, expenseCents: 2500, netCents: 97500 })
    expect(pl.uncategorized.count).toBe(0)
    const csv = (await w.olga.client.get(w.url(`/reports/export?${range}`))).body.csv as string
    const types = csv
      .trimEnd()
      .split('\r\n')
      .slice(1)
      .map((line) => line.split(',')[4])
    expect(types.sort()).toEqual(['expense', 'income', 'transfer', 'transfer'])
  })
})
