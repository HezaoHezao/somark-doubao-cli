/**
 * The three tiers. Every tier needs the official login first; the tier only decides where requests go.
 *   api      the official API the login returned, with the session token
 *   oxr      the free tier of the login's site (10 MB / 20 pages / 8 formats), without a credential
 *   private  the address the user set with `use private --url`, without a credential
 * There is no API key anywhere: no option, no environment variable, no config value.
 */
import * as fs from 'fs'
import * as path from 'path'
import type { Session } from './auth/session.js'
import { isLoopbackUrl, isOfficialHost, parseUrl } from './auth/sites.js'
import type { State, StateFile, Tier } from './auth/state.js'
import { tr } from './auth/locale.js'
import { FileTooLargeError, InvalidParamError, SoMarkError, UnsupportedFileError } from './errors.js'

export type { Tier } from './auth/state.js'

export const TIERS = ['api', 'oxr', 'private'] as const satisfies readonly Tier[]
export const DEFAULT_TIER: Tier = 'api'

/** The free tier (OXR) of each site. */
export const OXR_BASE_URLS = {
  cn: 'https://free-oxr.somark.cn/api/v1',
  ai: 'https://free-oxr.somark.ai/api/v1',
} as const

/**
 * Whether free-tier requests carry the session token. False while the free tier is anonymous (plan B in the
 * design). Set it to true once the backend accepts the official session on free-oxr (plan A).
 */
export const OXR_ACCEPTS_SESSION = false

export const DEFAULT_TIMEOUT = 60 // seconds
export const DEFAULT_MAX_RETRIES = 2

/** Free-tier (OXR) hard limits. A client-side guard: files are refused, never truncated. */
export const OXR_MAX_FILE_BYTES = 10 * 1024 * 1024
export const OXR_MAX_PAGES = 20
/** The 8 formats of the free tier. Office and the other formats only on api and private. */
export const OXR_ALLOWED_SUFFIXES = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.bmp', '.tif', '.tiff', '.webp'])

/** The tier is not set up: a usage problem, exit code 3. */
export class TierConfigError extends SoMarkError {
  constructor(message: string) {
    super(message, -1)
    this.name = 'TierConfigError'
  }
}

function stripSlashes(url: string): string {
  return url.replace(/\/+$/, '')
}

export function oxrBaseUrl(site: string | undefined): string {
  return site === 'ai' ? OXR_BASE_URLS.ai : OXR_BASE_URLS.cn
}

export function isOxrEndpoint(url: string | undefined): boolean {
  return (Object.values(OXR_BASE_URLS) as string[]).includes(stripSlashes(String(url ?? '').trim()))
}

export function normalizeTier(value: string | undefined): Tier | undefined {
  const choice = String(value ?? '').trim().toLowerCase()
  return (TIERS as readonly string[]).includes(choice) ? (choice as Tier) : undefined
}

export function currentTier(state: State): Tier {
  return normalizeTier(state.tier) ?? DEFAULT_TIER
}

export function hostOf(url: string | undefined): string {
  return parseUrl(url)?.host ?? ''
}

export interface PrivateUrl {
  /** Without trailing slashes. */
  url: string
  host: string
  /** Plain http to a host other than this machine: the documents travel unencrypted. */
  plaintext: boolean
}

/**
 * Check an address for `use private --url`. Whether it is the right server is the user's responsibility;
 * this only refuses what cannot be a private deployment.
 */
export function checkPrivateUrl(value: string): PrivateUrl {
  const text = String(value ?? '').trim()
  const url = parseUrl(text)
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    throw new TierConfigError(tr(
      `私有地址无效：${text || '(空)'}。需要 http:// 或 https:// 开头的完整地址，例如 https://ocr.example.com/api/v1`,
      `Invalid private address: ${text || '(empty)'}. Give a full http:// or https:// address, such as https://ocr.example.com/api/v1`,
    ))
  }
  if (url.search || url.hash) {
    throw new TierConfigError(tr('私有地址不能带 ? 或 # 部分', 'The private address cannot have a ? or # part.'))
  }
  const normalized = stripSlashes(url.href)
  if (isOxrEndpoint(normalized)) {
    throw new TierConfigError(tr('这是 SoMark 免费档的地址，请运行：somark-doubao use oxr', 'This is the SoMark free tier. Run: somark-doubao use oxr'))
  }
  if (isOfficialHost(normalized)) {
    throw new TierConfigError(tr('这是 SoMark 官网的地址，请运行：somark-doubao use api', 'This is the official SoMark API. Run: somark-doubao use api'))
  }
  return { url: normalized, host: url.host, plaintext: url.protocol === 'http:' && !isLoopbackUrl(normalized) }
}

/** Where one request goes, and whether it carries the session token. */
export interface Destination {
  tier: Tier
  baseUrl: string
  host: string
  sendSession: boolean
}

export function resolveDestination(state: State, session: Session): Destination {
  const tier = currentTier(state)
  if (tier === 'oxr') {
    const baseUrl = oxrBaseUrl(session.site)
    return { tier, baseUrl, host: hostOf(baseUrl), sendSession: OXR_ACCEPTS_SESSION }
  }
  if (tier === 'private') {
    const saved = state.privateBaseUrl
    if (!saved) {
      throw new TierConfigError(tr(
        '当前是私有化档，但还没有配置私有地址。请运行：somark-doubao use private --url <地址>，或 somark-doubao use api',
        'The private tier is selected but no address is set. Run: somark-doubao use private --url <address>, or somark-doubao use api',
      ))
    }
    // Checked again: the config file may have been edited by hand.
    const { url, host } = checkPrivateUrl(saved)
    return { tier, baseUrl: url, host, sendSession: false }
  }
  return { tier, baseUrl: session.baseUrl, host: hostOf(session.baseUrl), sendSession: true }
}

export function setTier(file: StateFile, tier: Tier, privateBaseUrl?: string): void {
  file.update(state => {
    state.tier = tier
    if (privateBaseUrl !== undefined) state.privateBaseUrl = privateBaseUrl
  })
}

export function tierLabel(tier: Tier): string {
  switch (tier) {
    case 'oxr':
      return tr('免费档（oxr）', 'free tier (oxr)')
    case 'private':
      return tr('私有化档（private）', 'private tier (private)')
    default:
      return tr('官网档（api）', 'official tier (api)')
  }
}

/** Pages of a PDF, or undefined when they cannot be counted. */
export async function pdfPageCount(file: string): Promise<number | undefined> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pdfium: any
  try {
    pdfium = await import('@hyzyla/pdfium')
  } catch {
    return undefined
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let library: any
  try {
    library = await pdfium.PDFiumLibrary.init()
    const document = await library.loadDocument(fs.readFileSync(file))
    try {
      return document.getPageCount()
    } finally {
      document.destroy()
    }
  } catch {
    return undefined
  } finally {
    library?.destroy()
  }
}

const OTHER_TIERS_HINT = 'Switch tiers only if the user asks: somark-doubao use api'

/** Refuse a parse on the free tier when a file is over its limits. Nothing is truncated. */
export async function enforceOxrInputLimits(files: string[]): Promise<void> {
  for (const file of files) {
    if (!fs.existsSync(file)) throw new InvalidParamError(`File not found: ${file}`)
    const suffix = path.extname(file).toLowerCase()
    if (!suffix || !OXR_ALLOWED_SUFFIXES.has(suffix)) {
      throw new UnsupportedFileError(
        `OXR free tier does not support '${suffix || '(no suffix)'}'. ${OTHER_TIERS_HINT}`,
        1104,
      )
    }
    const size = fs.statSync(file).size
    if (size > OXR_MAX_FILE_BYTES) {
      const mb = size / (1024 * 1024)
      throw new FileTooLargeError(
        `OXR free tier limit is 10 MB / 20 pages; file is ${mb.toFixed(2)} MB. ` +
          `Refuse to parse (will not truncate). ${OTHER_TIERS_HINT}`,
        1132,
      )
    }
    if (suffix === '.pdf') {
      const pages = await pdfPageCount(file)
      if (pages === undefined) {
        throw new FileTooLargeError(
          `OXR free tier limit is 10 MB / 20 pages; could not confirm the PDF page count. Refuse to parse. ${OTHER_TIERS_HINT}`,
          1132,
        )
      }
      if (pages > OXR_MAX_PAGES) {
        throw new FileTooLargeError(
          `OXR free tier limit is 10 MB / 20 pages; PDF has ${pages} pages. ` +
            `Refuse to parse (will not truncate). ${OTHER_TIERS_HINT}`,
          1132,
        )
      }
    }
  }
}
