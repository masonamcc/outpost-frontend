import {exitCode, sshLoginError} from './sshErrors.js'

// The line the backend's scripts.js prints on the other machine right before
// the script starts.
const START_MARKER = '--- Running as'

// Output of a script run -> how it went.
//   { state: 'ok' | 'failed' | 'error', exitCode, message }
// 'failed' = the script ran and exited non-zero; 'error' = it never ran
// (couldn't log in, sudo refused, machine unreachable…).
export function processScriptRun(output, sudo) {
    const text = String(output || '')
    const code = exitCode(text)
    const markerAt = text.indexOf(START_MARKER)

    if (markerAt === -1) {
        return {
            state: 'error',
            exitCode: code,
            message: sshLoginError(text, code) || "The script didn't start. See the output for details.",
        }
    }

    // With sudo, the password is only checked once the script is about to run.
    if (sudo && code !== 0) {
        const sudoError = sshLoginError(text.slice(markerAt), null)
        if (sudoError?.includes('sudo')) {
            return {state: 'error', exitCode: code, message: sudoError}
        }
    }

    if (code === 0) return {state: 'ok', exitCode: 0, message: 'Finished successfully.'}
    if (code === null) return {state: 'failed', exitCode: null, message: 'The connection ended before the script finished.'}
    return {state: 'failed', exitCode: code, message: `The script exited with code ${code}.`}
}
