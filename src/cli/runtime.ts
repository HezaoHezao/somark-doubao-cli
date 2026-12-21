/** Builds the client a command uses: the login first, then the tier decides the address and the credential. */
import type { Command } from 'commander'
import { AuthUnavailableError, NotLoggedInError, SessionExpiredError, SessionStoreError } from '../auth/errors.js'
import { text, tr } from '../auth/locale.js'
import type { SessionManager } from '../auth/session-manager.js'
import type { Session } from '../auth/session.js'
import { SoMark } from '../client.js'
import { hostOf, resolveDestination, tierLabel, TierConfigError, type Destination } from '../config.js'
import { AuthenticationError, ConnectionError, InvalidParamError } from '../errors.js'
import { cliSessions } from './sessions.js'

export interface GlobalOptions {
  timeout?: number
}

export function globalOptions(cmd: Command): GlobalOptions {
  const opts = cmd.optsWithGlobals()
  const timeout = opts.timeout ? Number(opts.timeout) : undefined
  return { timeout: timeout && Number.isFinite(timeout) && timeout > 0 ? timeout : undefined }
}

export function notLoggedIn(sessions: SessionManager): NotLoggedInError {
  return new NotLoggedInError(tr(
    `尚未登录 SoMark。${text(sessions.app.loginAgain)}`,
    `Not logged in to SoMark. ${text(sessions.app.loginAgain)}`,
  ))
}

/** The saved login. Every tier needs it. */
export async function requireSession(sessions: SessionManager = cliSessions()): Promise<Session> {
  const session = await sessions.load()
  if (!session) throw notLoggedIn(sessions)
  return session
}

/** What the request is for: usage on the free tier reports the official account, which the free tier does not use. */
export type Purpose = 'parse' | 'usage'

/**
 * A client for the current tier. The session token goes only to the official API the login returned; the free
 * tier and a private deployment get no credential. One notice line goes to stderr: stdout carries the result.
 */
export async function makeClient(cmd: Command, purpose: Purpose = 'parse'): Promise<SoMark> {
  const sessions = cliSessions()
  const session = await requireSession(sessions)
  const state = sessions.state.read()
  let destination: Destination = resolveDestination(state, session)
  if (purpose === 'usage' && destination.tier === 'oxr') {
    destination = { tier: 'api', baseUrl: session.baseUrl, host: hostOf(session.baseUrl), sendSession: true }
    console.error(tr(
      '当前是免费档，免费档不消耗账户余额。下面是 SoMark 账户的余额和用量。',
      'The free tier is in use and does not draw on the account. Below are the SoMark account balance and usage.',
    ))
  }
  console.error(tr(
    `[somark-doubao] ${tierLabel(destination.tier)} · ${destination.host}`,
    `[somark-doubao] ${tierLabel(destination.tier)} · ${destination.host}`,
  ))

  const { timeout } = globalOptions(cmd)
  const options = { baseUrl: destination.baseUrl, timeout, tier: destination.tier }
  if (!destination.sendSession) return new SoMark(options)
  return new SoMark(options, {
    accessToken: () => sessions.accessToken(session),
    recover: rejected => sessions.recover(session, rejected),
    expiredMessage: () => sessions.expiredMessage(),
  })
}

/** Exit code 2: the login or the connection needs attention, not the document. */
export function isCredentialOrConnectionError(err: unknown): boolean {
  return (
    err instanceof AuthenticationError ||
    err instanceof ConnectionError ||
    err instanceof SessionExpiredError ||
    err instanceof SessionStoreError ||
    err instanceof AuthUnavailableError ||
    err instanceof NotLoggedInError
  )
}

/** 0 success, 1 other failure, 2 login or connection, 3 usage error (bad arguments, tier not set up). */
export function exitCodeFor(err: unknown): number {
  if (err instanceof TierConfigError) return 3
  if (isCredentialOrConnectionError(err)) return 2
  return 1
}

/** For usage: a bad date or filter is the caller's mistake. */
export function usageExitCodeFor(err: unknown): number {
  if (err instanceof InvalidParamError) return 3
  return exitCodeFor(err)
}
