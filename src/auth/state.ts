/**
 * Non-secret settings in ~/.somark-doubao/config.json: the tier, the private deployment's address, which site
 * holds the session, the device label and the device id. Tokens never go here: they live in the system
 * credential store. This directory is separate from the general somark CLI's ~/.somark.
 */
import { randomBytes, randomUUID } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { asRecord } from './request.js'

export type Tier = 'api' | 'oxr' | 'private'

export interface State {
  /** The tier requests go to. Missing means api. */
  tier?: Tier
  /** The private deployment's API address, set by `use private --url`. */
  privateBaseUrl?: string
  /** client_id -> site of the saved session */
  sessions?: Record<string, string>
  deviceLabel?: string
  /**
   * A random id made on the first login, with nothing about the machine in it. The server uses it to tell
   * that this application logs in again on the same device, and then replaces the earlier authorization.
   */
  deviceId?: string
}

const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/

export function stateDir(): string {
  return path.join(os.homedir(), '.somark-doubao')
}

export class StateFile {
  readonly file: string

  constructor(dir: string = stateDir()) {
    this.file = path.join(dir, 'config.json')
  }

  read(): State {
    try {
      return (asRecord(JSON.parse(fs.readFileSync(this.file, 'utf-8'))) ?? {}) as State
    } catch {
      return {}
    }
  }

  update(change: (state: State) => void): void {
    const state = this.read()
    change(state)
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    const temporary = `${this.file}.${randomUUID()}.tmp`
    fs.writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', { encoding: 'utf-8', mode: 0o600 })
    try {
      fs.renameSync(temporary, this.file)
    } catch (err) {
      fs.rmSync(temporary, { force: true })
      throw err
    }
  }

  /** This device's id, made and saved the first time. Undefined when it cannot be saved: an id that changes every time is no use. */
  deviceId(): string | undefined {
    const known = this.read().deviceId
    if (typeof known === 'string' && DEVICE_ID.test(known)) return known
    const created = randomBytes(24).toString('base64url')
    try {
      this.update(state => {
        state.deviceId = created
      })
    } catch {
      return undefined
    }
    return created
  }
}
