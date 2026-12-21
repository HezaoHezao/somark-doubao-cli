import { Command } from 'commander'
import chalk from 'chalk'
import { tr } from '../../auth/locale.js'
import type { Session } from '../../auth/session.js'
import { currentTier, hostOf, oxrBaseUrl, OXR_ACCEPTS_SESSION, tierLabel, type Tier } from '../../config.js'
import type { State } from '../../auth/state.js'
import { examples } from '../help.js'
import { CLI_NAME, cliSessions } from '../sessions.js'
import { registerAuthWaitCommand } from './login.js'

export function registerAuthCommands(program: Command): void {
  const auth = program.command('auth').description('Login status, waiting for a browser approval, logout')

  for (const parent of [program, auth]) {
    parent
      .command('status')
      .description('Whether this machine is logged in, and which tier requests go to. Never prints a token')
      .option('--json', 'One line of JSON. "authorized" is true when the SoMark login is valid')
      .addHelpText('after', examples(`${CLI_NAME} status`, `${CLI_NAME} status --json`))
      .action(showStatus)
  }
  registerAuthWaitCommand(auth)
  for (const parent of [program, auth]) {
    parent
      .command('logout')
      .description('Revoke the SoMark login on the server and remove it from this machine. The tier stays')
      .action(logout)
  }
}

export interface StatusPayload {
  authorized: boolean
  tier: Tier
  site: string | null
  project_id: string | null
  project_name: string | null
  /** Where requests of the current tier go. Only the host, never a full address. */
  host: string | null
  /** Whether requests of the current tier carry the login token. */
  sends_login: boolean
  session_expires_at: string | null
  pending_login: boolean
  /** Why the current tier cannot be used yet, when it cannot. */
  problem: string | null
}

export function statusPayload(state: State, session: Session | undefined, pendingLogin: boolean): StatusPayload {
  const tier = currentTier(state)
  let host: string | null = null
  let problem: string | null = null
  let sendsLogin = false
  if (tier === 'api') {
    host = session ? hostOf(session.baseUrl) : null
    sendsLogin = true
  } else if (tier === 'oxr') {
    host = hostOf(oxrBaseUrl(session?.site))
    sendsLogin = OXR_ACCEPTS_SESSION
  } else {
    host = state.privateBaseUrl ? hostOf(state.privateBaseUrl) || null : null
    if (!host) problem = tr(`私有化档还没有配置地址：${CLI_NAME} use private --url <地址>`, `No private address: ${CLI_NAME} use private --url <address>`)
  }
  if (!session) problem = tr(`尚未登录：${CLI_NAME} login`, `Not logged in: ${CLI_NAME} login`)
  return {
    authorized: session !== undefined,
    tier,
    site: session?.site ?? null,
    project_id: session?.projectId ?? null,
    project_name: session?.projectName ?? null,
    host,
    sends_login: session !== undefined && sendsLogin,
    session_expires_at: session ? new Date(session.sessionExpiresAt * 1000).toISOString() : null,
    pending_login: pendingLogin,
    problem,
  }
}

/** Local only, no network: Doubao runs this to decide whether to show "connected". Always exit code 0. */
async function showStatus(opts: { json?: boolean }): Promise<void> {
  const sessions = cliSessions()
  const session = await sessions.load()
  let pending = false
  try {
    pending = !session && (await sessions.loadPending()) !== undefined
  } catch {
    pending = false
  }
  const payload = statusPayload(sessions.state.read(), session, pending)

  if (opts.json) {
    console.log(JSON.stringify(payload))
    return
  }
  console.log(`authorized=${payload.authorized}`)
  console.log(`tier=${payload.tier}`)
  if (session) {
    console.log(tr(`已登录 · 站点 ${session.site} · 账号 ${session.accountLabel}`, `Logged in · site ${session.site} · account ${session.accountLabel}`))
    console.log(tr(`项目：${session.projectName}（${session.projectId}）`, `Project: ${session.projectName} (${session.projectId})`))
    console.log(tr(`登录有效期至：${payload.session_expires_at}`, `Login valid until: ${payload.session_expires_at}`))
  } else if (pending) {
    console.log(tr(`有一个登录在等待浏览器确认：${CLI_NAME} auth wait`, `A login is waiting for browser approval: ${CLI_NAME} auth wait`))
  }
  console.log(tr(`档位：${tierLabel(payload.tier)}`, `Tier: ${tierLabel(payload.tier)}`) + (payload.host ? ` · ${payload.host}` : ''))
  if (payload.problem) console.log(chalk.yellow(payload.problem))
}

async function logout(): Promise<void> {
  const sessions = cliSessions()
  await sessions.clearPending()
  const { hadSession, revoked, removed } = await sessions.logout()
  if (!hadSession) {
    console.log(tr('本机没有 SoMark 登录', 'No SoMark login on this machine'))
    return
  }
  console.log(chalk.green(`✓ ${tr('已退出 SoMark 登录。档位设置保留，重新登录后继续使用', 'Logged out of SoMark. The tier setting stays for the next login')}`))
  if (!revoked) {
    console.log(tr('服务端撤销未确认，请到工作台撤销', 'Server-side revocation was not confirmed. Revoke it in the workbench.'))
  }
  if (!removed) {
    console.log(tr(
      '本机凭据库里的会话记录没能删除，CLI 之后不会再使用它',
      'The session could not be removed from the system credential store. The CLI will not use it again.',
    ))
  }
}
