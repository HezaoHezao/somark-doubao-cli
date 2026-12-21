/** The CLI's browser-authorized session. One fixed application: the Doubao plugin's registered client. */
import type { AuthApp } from '../auth/app.js'
import { SessionManager } from '../auth/session-manager.js'

/** Must match the client registered in the backend's integration_clients. */
export const CLIENT_ID = 'somark-doubao'
export const CLI_NAME = 'somark-doubao'

export function cliApp(): AuthApp {
  return {
    // Credential-store service name: the package name, separate from the general somark CLI's entries.
    service: CLI_NAME,
    clientId: CLIENT_ID,
    displayName: { zh: 'SoMark 文档解析（豆包）', en: 'SoMark Document Parsing (Doubao)' },
    loginAgain: {
      zh: `请在豆包中重新连接 SoMark，或运行 ${CLI_NAME} login`,
      en: `Reconnect SoMark in Doubao, or run ${CLI_NAME} login.`,
    },
  }
}

export function cliSessions(): SessionManager {
  return new SessionManager(cliApp())
}
