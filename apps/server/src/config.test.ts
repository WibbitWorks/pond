import { describe, expect, it } from 'vitest'
import { describeConfigError, loadConfig } from './config'

describe('loadConfig(env): secure cookies', () => {
  /**
   * Inputs:   NODE_ENV=production, alone and with POND_COOKIE_SECURE=false
   * Expected: Secure cookies both times: nothing can turn them off in production
   */
  it('always uses Secure cookies in production', () => {
    expect(loadConfig({ NODE_ENV: 'production' }).cookieSecure).toBe(true)
    const asked = loadConfig({ NODE_ENV: 'production', POND_COOKIE_SECURE: 'false' })
    expect(asked.cookieSecure).toBe(true)
  })

  /**
   * Inputs:   development, with no setting, "false" and "true"
   * Expected: off, off and on, so plain-HTTP development works and can still be tried Secure
   */
  it('leaves development to the setting', () => {
    expect(loadConfig({}).cookieSecure).toBe(false)
    expect(loadConfig({ POND_COOKIE_SECURE: 'false' }).cookieSecure).toBe(false)
    expect(loadConfig({ POND_COOKIE_SECURE: 'true' }).cookieSecure).toBe(true)
  })
})

describe('loadConfig(env): HSTS and time zone', () => {
  /**
   * Inputs:   no POND_HSTS, "false" and "true"
   * Expected: on only for "true"
   */
  it('keeps HSTS off unless turned on', () => {
    expect(loadConfig({ NODE_ENV: 'production' }).hsts).toBe(false)
    expect(loadConfig({ POND_HSTS: 'false' }).hsts).toBe(false)
    expect(loadConfig({ POND_HSTS: 'true' }).hsts).toBe(true)
  })

  /**
   * Inputs:   "America/Chicago", then "Central" and an empty value
   * Expected: the first is used; the others stop Pond at startup, because a wrong zone would
   *           quietly shift bank dates and backup times
   */
  it('refuses a time zone that does not exist', () => {
    expect(loadConfig({ POND_TIMEZONE: 'America/Chicago' }).timeZone).toBe('America/Chicago')
    expect(() => loadConfig({ POND_TIMEZONE: 'Central' })).toThrow(/time zone/)
    expect(() => loadConfig({ POND_TIMEZONE: '' })).toThrow(/time zone/)
  })
})

describe('describeConfigError(err)', () => {
  /**
   * Inputs:   the error from loadConfig with POND_TIMEZONE set to "American/Chicago"
   * Expected: one plain line naming POND_TIMEZONE and how to fix it, with no block of validation text
   */
  it('names the wrong setting in one line', () => {
    let text = ''
    try {
      loadConfig({ POND_TIMEZONE: 'American/Chicago' })
    } catch (err) {
      text = describeConfigError(err)
    }
    expect(text).toBe(
      'POND_TIMEZONE is wrong: Not a time zone, like America/Chicago (check the spelling, such as America and not American). Fix it in .env.',
    )
  })
})

describe('loadConfig(env): update check', () => {
  /**
   * Inputs:   production with no setting, with "false", and development and test with no setting
   * Expected: on only in production and not switched off, so development and tests never call GitHub
   */
  it('asks GitHub only in production, unless turned off', () => {
    expect(loadConfig({ NODE_ENV: 'production' }).updateCheck).toBe(true)
    expect(loadConfig({ NODE_ENV: 'production', POND_UPDATE_CHECK: 'false' }).updateCheck).toBe(
      false,
    )
    expect(loadConfig({}).updateCheck).toBe(false)
    expect(loadConfig({ NODE_ENV: 'test' }).updateCheck).toBe(false)
  })
})
