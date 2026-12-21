import * as fs from 'fs'
import * as path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dumpSession, type Session } from '../src/auth/session'

const mocks = vi.hoisted(() => ({ home: '', entries: new Map<string, string>(), open: vi.fn() }))

vi.mock('os', async importOriginal => {
  const actual = await importOriginal<typeof import('os')>()
  return { ...actual, homedir: () => mocks.home, default: { ...actual, homedir: () => mocks.home } }
})
vi.mock('open', () => ({ default: mocks.open }))
vi.mock('@napi-rs/keyring', () => {
  class Entry {
    private id: string
    constructor(service: string, user: string) {
      this.id = `${service}/${user}`
    }
    getPassword = () => mocks.entries.get(this.id) ?? null
    setPassword = (value: string) => void mocks.entries.set(this.id, value)
    deletePassword = () => mocks.entries.delete(this.id)
  }
  return { default: { Entry }, Entry }
})

/** The status regex of com.doubao/cli.json, as Doubao applies it to stdout. */
const STATUS_MATCH = /"authorized"\s*:\s*true/
const ENTRY = 'somark-doubao/cn:somark-doubao'
const PENDING = 'somark-doubao/pending:somark-doubao'
const now = (): number => Date.now() / 1000

function session(changes: Partial<Session> = {}): Session {
  return {
    site: 'cn',
    clientId: 'somark-doubao',
    sessionId: 7,
    accountLabel: '账号',
    projectId: 'prj_1',
    projectName: '项目',
    baseUrl: 'https://somark.cn/api/v1',
    accessToken: 'access-1',
    refreshToken: 'refresh-1',
    accessExpiresAt: now() + 900,
    sessionExpiresAt: now() + 86400,
    configuredAt: now(),
    ...changes,
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

class Exit extends Error {
  constructor(readonly code: unknown) {
    super(`exit ${String(code)}`)
  }
}

describe('somark-doubao CLI', () => {
  let out: string[]
  let err: string[]
  let stdout: string[]
  let requests: Array<{ url: string; headers: Record<string, string>; body: unknown }>
  let answer: (url: string, body: unknown) => Response

  beforeEach(async () => {
    vi.resetModules()
    const os = await vi.importActual<typeof import('os')>('os')
    mocks.home = fs.mkdtempSync(path.join(os.tmpdir(), 'somark-doubao-'))
    mocks.entries.clear()
    mocks.open.mockReset()
    for (const name of ['SOMARK_AUTH_ORIGIN', 'SOMARK_DEVICE_LABEL', 'SOMARK_API_KEY', 'SOMARK_BASE_URL']) vi.stubEnv(name, '')
    vi.stubEnv('SOMARK_LANG', 'zh')
    out = []
    err = []
    stdout = []
    requests = []
    vi.spyOn(console, 'log').mockImplementation(line => void out.push(String(line)))
    vi.spyOn(console, 'error').mockImplementation(line => void err.push(String(line)))
    vi.spyOn(process.stdout, 'write').mockImplementation(chunk => {
      stdout.push(String(chunk))
      return true
    })
    vi.spyOn(process, 'exit').mockImplementation(code => {
      throw new Exit(code)
    })
    answer = () => json({ code: 0, data: {} })
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body
      requests.push({ url, headers: (init.headers ?? {}) as Record<string, string>, body })
      return answer(url, body)
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    fs.rmSync(mocks.home, { recursive: true, force: true })
    process.exitCode = undefined
  })

  async function run(...args: string[]): Promise<void> {
    const { buildProgram } = await import('../src/cli/program')
    const program = buildProgram().exitOverride()
    await program.parseAsync(['node', 'somark-doubao', ...args])
  }

  const dir = (): string => path.join(mocks.home, '.somark-doubao')
  const config = (): Record<string, unknown> => {
    const file = path.join(dir(), 'config.json')
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) : {}
  }
  const writeConfig = (changes: Record<string, unknown>): void => {
    fs.mkdirSync(dir(), { recursive: true })
    fs.writeFileSync(path.join(dir(), 'config.json'), JSON.stringify({ ...config(), ...changes }))
  }
  /** As after `somark-doubao login`: the session in the credential store, its site in config.json. */
  const signIn = (value = session(), tier = 'api'): void => {
    mocks.entries.set(ENTRY, dumpSession(value))
    writeConfig({ sessions: { 'somark-doubao': value.site }, tier })
  }
  const lastJson = (): Record<string, unknown> => JSON.parse(out[out.length - 1])
  const answerLogin = (): void => {
    answer = url => {
      if (url.endsWith('/requests')) {
        return json({
          code: 0,
          data: {
            request_id: 'r1',
            verification_uri: 'https://somark.cn/authorize?code=ABCD',
            verification_code: 'ABCD-EFGH',
            device_code: 'secret-device-code',
            expires_in: 600,
            interval: 1,
          },
        })
      }
      return json({
        code: 0,
        data: {
          status: 'approved',
          access_token: 'access-9',
          refresh_token: 'refresh-9',
          expires_in: 900,
          session_expires_at: '2099-01-01T00:00:00',
          session_id: 9,
          account_label: '我的账号',
          project: { id: 'prj_9', name: '新项目' },
          base_url: 'https://somark.cn/api/v1',
        },
      })
    }
  }
  const parsed = (): Response =>
    json({ code: 0, data: { task_id: 't1', metadata: { page_num: 1 }, result: { outputs: { markdown: '# ok\n' } } } })
  const file = (name = 'a.pdf', content = '%PDF-1.4\n'): string => {
    const target = path.join(mocks.home, name)
    fs.writeFileSync(target, content)
    return target
  }
  const sent = (index: number) => ({
    url: requests[index].url,
    bearer: requests[index].headers.Authorization,
    apiKey: (requests[index].body as FormData).get('api_key'),
  })

  describe('login and status', () => {
    it('reports not authorized, as JSON Doubao can match, with exit code 0', async () => {
      await run('status', '--json')
      expect(lastJson()).toMatchObject({ authorized: false, tier: 'api', site: null })
      expect(out[out.length - 1]).not.toMatch(STATUS_MATCH)
      expect(process.exitCode).toBeUndefined()
      expect(requests).toHaveLength(0)
    })

    it('logs in as somark-doubao and keeps tokens only in the credential store', async () => {
      answerLogin()
      await run('login', '--device-label', '我的电脑')
      expect(requests[0].url).toBe('https://somark.cn/api/v2/integration_auth/requests')
      expect(requests[0].body).toEqual({
        client_id: 'somark-doubao',
        authorization_mode: 'project',
        device_label: '我的电脑',
        device_id: expect.stringMatching(/^[A-Za-z0-9_-]{16,64}$/),
      })
      expect(mocks.open).toHaveBeenCalledWith('https://somark.cn/authorize?code=ABCD')
      expect(out).toContain('verification_code=ABCD-EFGH')
      expect(out.join('\n')).toContain('项目：新项目（prj_9）')
      expect(out.join('\n')).toContain('当前档位：官网档（api）')
      expect([...mocks.entries.keys()]).toEqual([ENTRY])
      expect(config()).toMatchObject({ tier: 'api', sessions: { 'somark-doubao': 'cn' } })

      const files = fs.readdirSync(dir()).map(name => fs.readFileSync(path.join(dir(), name), 'utf-8'))
      const everything = [...out, ...err, ...files].join('\n')
      for (const secret of ['access-9', 'refresh-9', 'secret-device-code']) expect(everything).not.toContain(secret)
      expect(fs.existsSync(path.join(mocks.home, '.somark'))).toBe(false)

      await run('status', '--json')
      expect(out[out.length - 1]).toMatch(STATUS_MATCH)
      expect(lastJson()).toMatchObject({ authorized: true, tier: 'api', site: 'cn', project_id: 'prj_9', host: 'somark.cn', sends_login: true })
      expect(out[out.length - 1]).not.toContain('access-9')
    })

    it('does not start a second login when already logged in, unless --force', async () => {
      signIn()
      await run('login')
      expect(requests).toHaveLength(0)
      expect(out.join('\n')).toContain('已登录，无需重复登录')

      answerLogin()
      await run('login', '--force', '--no-open')
      expect(requests.map(r => r.url)).toContain('https://somark.cn/api/v2/integration_auth/token')
    })

    it('starts a login with --no-wait and finishes it with auth wait', async () => {
      answerLogin()
      await run('login', '--no-wait', '--no-open')
      expect(out).toContain('status=authorization_required')
      expect(requests).toHaveLength(1)
      expect(mocks.entries.get(PENDING)).toContain('secret-device-code')
      expect(out.join('\n')).not.toContain('secret-device-code')
      await run('status', '--json')
      expect(lastJson()).toMatchObject({ authorized: false, pending_login: true })

      await run('auth', 'wait', '--timeout', '30s')
      expect(requests[1].body).toEqual({ client_id: 'somark-doubao', device_code: 'secret-device-code' })
      expect(mocks.entries.has(PENDING)).toBe(false)
      await run('status', '--json')
      expect(lastJson()).toMatchObject({ authorized: true, pending_login: false })
    })

    it('says so when auth wait has nothing to wait for', async () => {
      await expect(run('auth', 'wait')).rejects.toThrow('exit 2')
      expect(err.join('\n')).toContain('没有等待中的登录')
    })

    it('logs out on the server and keeps the tier', async () => {
      signIn(session(), 'oxr')
      await run('logout')
      expect(requests.map(r => r.url)).toEqual(['https://somark.cn/api/v2/integration_auth/revoke'])
      expect(mocks.entries.size).toBe(0)
      expect(config()).toMatchObject({ tier: 'oxr' })
      await run('status', '--json')
      expect(lastJson()).toMatchObject({ authorized: false, tier: 'oxr' })
    })

    it('has no API key option', async () => {
      await expect(run('--api-key', 'sk-x', 'status')).rejects.toThrow()
      await expect(run('login', '--api-key', 'sk-x')).rejects.toThrow()
      expect(requests).toHaveLength(0)
    })
  })

  describe('every tier needs the login', () => {
    it('parses nothing and switches nothing without it', async () => {
      await expect(run('parse', file())).rejects.toThrow('exit 2')
      expect(err.join('\n')).toContain('尚未登录 SoMark')
      await expect(run('use', 'oxr')).rejects.toThrow('exit 2')
      await expect(run('use', 'private', '--url', 'https://private.example/api/v1')).rejects.toThrow('exit 2')
      expect(requests).toHaveLength(0)
      expect(config().tier).toBeUndefined()
    })

    it('shows the tier without the login', async () => {
      await run('use')
      expect(out).toContain('tier=api')
      expect(out.join('\n')).toContain('尚未登录')
    })
  })

  describe('official tier', () => {
    it('sends the session as Bearer to the login address only, never an API key', async () => {
      signIn()
      vi.stubEnv('SOMARK_API_KEY', 'sk-from-env')
      vi.stubEnv('SOMARK_BASE_URL', 'https://elsewhere.example/api/v1')
      answer = parsed
      await run('parse', file())
      expect(sent(0)).toEqual({ url: 'https://somark.cn/api/v1/parse/sync', bearer: 'Bearer access-1', apiKey: null })
      expect(stdout.join('')).toBe('# ok\n')
      expect(err.join('\n')).toContain('官网档（api） · somark.cn')
    })

    it('reports a login that can no longer be renewed', async () => {
      signIn(session({ accessExpiresAt: 0 }))
      answer = () => json({ code: 401, message: '', data: { reason: 'session_revoked' } }, 401)
      await expect(run('usage')).rejects.toThrow('exit 2')
      expect(err.join('\n')).toContain('请在豆包中重新连接 SoMark')
      expect(mocks.entries.has(ENTRY)).toBe(false)
    })
  })

  describe('free tier', () => {
    it('switches with the login kept, and parses on free-oxr without a credential', async () => {
      signIn()
      await run('use', 'oxr')
      expect(out).toContain('tier=oxr')
      expect(out).toContain('host=free-oxr.somark.cn')
      expect(mocks.entries.has(ENTRY)).toBe(true)

      answer = parsed
      await run('parse', file('a.png', 'png'))
      expect(sent(0)).toEqual({ url: 'https://free-oxr.somark.cn/api/v1/parse/sync', bearer: undefined, apiKey: null })
      await run('status', '--json')
      expect(lastJson()).toMatchObject({ authorized: true, tier: 'oxr', host: 'free-oxr.somark.cn', sends_login: false })
    })

    it('uses the free tier of the login site', async () => {
      signIn(session({ site: 'ai', baseUrl: 'https://somark.ai/api/v1' }), 'oxr')
      mocks.entries.set('somark-doubao/ai:somark-doubao', mocks.entries.get(ENTRY)!)
      writeConfig({ sessions: { 'somark-doubao': 'ai' } })
      answer = parsed
      await run('parse', file('a.png', 'png'))
      expect(sent(0).url).toBe('https://free-oxr.somark.ai/api/v1/parse/sync')
    })

    it('refuses a format the free tier does not take, and does not switch tiers', async () => {
      signIn(session(), 'oxr')
      await expect(run('parse', file('a.docx', 'x'))).rejects.toThrow('exit 1')
      expect(requests).toHaveLength(0)
      expect(config().tier).toBe('oxr')
    })

    it('reports the official account for usage', async () => {
      signIn(session(), 'oxr')
      await run('usage', '--format', 'json')
      expect(requests[0].url).toBe('https://somark.cn/api/v1/usage')
      expect(requests[0].headers.Authorization).toBe('Bearer access-1')
      expect(err.join('\n')).toContain('免费档不消耗账户余额')
    })
  })

  describe('private tier', () => {
    it('sends documents to the address the user set, with no credential, after a risk notice', async () => {
      signIn()
      await run('use', 'private', '--url', 'https://ocr.example.com/api/v1/')
      expect(out).toContain('tier=private')
      expect(out).toContain('host=ocr.example.com')
      expect(out.join('\n')).toContain('由您自行负责')
      expect(config()).toMatchObject({ tier: 'private', privateBaseUrl: 'https://ocr.example.com/api/v1' })

      answer = parsed
      await run('parse', file())
      expect(sent(0)).toEqual({ url: 'https://ocr.example.com/api/v1/parse/sync', bearer: undefined, apiKey: null })
      expect(err.join('\n')).toContain('私有化档（private） · ocr.example.com')

      await run('status', '--json')
      expect(lastJson()).toMatchObject({ authorized: true, tier: 'private', host: 'ocr.example.com', sends_login: false })
      expect(out[out.length - 1]).not.toContain('https://ocr.example.com')
    })

    it('goes back to the saved address with use private', async () => {
      signIn()
      writeConfig({ privateBaseUrl: 'https://ocr.example.com/api/v1' })
      await run('use', 'private')
      expect(config().tier).toBe('private')
      await run('use', 'api')
      expect(config()).toMatchObject({ tier: 'api', privateBaseUrl: 'https://ocr.example.com/api/v1' })
    })

    it('warns about plain http, and refuses official, free-tier and malformed addresses', async () => {
      signIn()
      await run('use', 'private', '--url', 'http://10.0.0.8:8090/api/v1')
      expect(out.join('\n')).toContain('明文传输')
      await run('use', 'private', '--url', 'http://127.0.0.1:8090/api/v1')
      expect(out.filter(line => line.includes('明文传输'))).toHaveLength(1)

      for (const bad of ['https://somark.cn/api/v1', 'https://free-oxr.somark.cn/api/v1', 'ftp://x', 'not a url', 'https://u:p@host/api']) {
        await expect(run('use', 'private', '--url', bad)).rejects.toThrow('exit 3')
      }
      await expect(run('use', 'private')).resolves.toBeUndefined()
      await expect(run('use', 'oxr', '--url', 'https://ocr.example.com')).rejects.toThrow('exit 3')
    })

    it('asks for an address when none is set', async () => {
      signIn(session(), 'private')
      await expect(run('use', 'private')).rejects.toThrow('exit 3')
      await expect(run('parse', file())).rejects.toThrow('exit 3')
      expect(requests).toHaveLength(0)
      await run('status', '--json')
      expect(lastJson()).toMatchObject({ authorized: true, tier: 'private', host: null })
      expect(String(lastJson().problem)).toContain('use private --url')
    })
  })
})
