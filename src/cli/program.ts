import { Command } from 'commander'
import pkg from '../../package.json' with { type: 'json' }
import { registerParseCommand } from './commands/parse.js'
import { registerUsageCommand } from './commands/usage.js'
import { registerDoctorCommand } from './commands/doctor.js'
import { registerLoginCommand } from './commands/login.js'
import { registerAuthCommands } from './commands/auth.js'
import { registerUseCommand } from './commands/use.js'
import { examples } from './help.js'
import { CLI_NAME } from './sessions.js'
import { setWarningsSuppressed } from '../warnings.js'

export function buildProgram(): Command {
  const program = new Command()

  program
    .name(CLI_NAME)
    .description(
      'SoMark document parsing for the Doubao Work plugin. Log in once in the browser, then parse on the official ' +
        'tier (api), the free tier (oxr) or your private deployment (private). No API key is accepted.',
    )
    .version(pkg.version)
    .helpOption('-h, --help', 'display help for command')
    .option('--timeout <seconds>', 'Request timeout in seconds', '60')
    .option('--no-warnings', 'Suppress SoMark warnings')
    .addHelpText('after', examples(
      `${CLI_NAME} login`,
      `${CLI_NAME} status --json`,
      `${CLI_NAME} parse document.pdf --formats md,json --out parsed/`,
      `${CLI_NAME} use oxr`,
      `${CLI_NAME} usage`,
    ))

  registerLoginCommand(program)
  registerAuthCommands(program)
  registerUseCommand(program)
  registerParseCommand(program)
  registerUsageCommand(program)
  registerDoctorCommand(program)

  program.hook('preAction', (_thisCommand, actionCommand) => {
    const optsWithGlobals = actionCommand.optsWithGlobals?.() ?? program.opts()
    setWarningsSuppressed(Boolean(optsWithGlobals.warnings === false))
  })
  return program
}
