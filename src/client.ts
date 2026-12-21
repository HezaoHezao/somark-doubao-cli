import { DEFAULT_MAX_RETRIES, DEFAULT_TIMEOUT } from './config.js'
import { HttpClient, type SessionCredential } from './http.js'
import { DocumentParser } from './resources/parser.js'
import { UsageClient } from './resources/usage.js'

export interface SoMarkOptions {
  /** Decided by the tier, never by the caller: see resolveDestination. */
  baseUrl: string
  timeout?: number
  maxRetries?: number
  tier?: string
}

export class SoMark {
  parser: DocumentParser
  usage: UsageClient
  private _http: HttpClient

  /** @param session The official login's token. Only the official tier passes one. */
  constructor(opts: SoMarkOptions, session?: SessionCredential) {
    this._http = new HttpClient({
      baseUrl: opts.baseUrl,
      timeout: opts.timeout ?? DEFAULT_TIMEOUT,
      maxRetries: opts.maxRetries ?? DEFAULT_MAX_RETRIES,
      session,
      tier: opts.tier,
    })
    this.parser = new DocumentParser(this._http)
    this.usage = new UsageClient(this._http)
  }

  get baseUrl(): string {
    return this._http.getBaseUrl()
  }
}
