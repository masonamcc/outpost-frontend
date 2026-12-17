import {useEffect, useRef} from "react";
import {Terminal} from "@xterm/xterm";
import {FitAddon} from "@xterm/addon-fit";
import '@xterm/xterm/css/xterm.css'
import {getToken} from "../scripts/api.js";

// The colours of the current look, read from the CSS variables.
function terminalTheme() {
    const css = getComputedStyle(document.documentElement)
    const v = (name, fallback) => css.getPropertyValue(name).trim() || fallback
    return {
        background: v('--bg', '#0d0f0e'),
        foreground: v('--text-h', '#e6e9e2'),
        cursor: v('--accent', '#5cbeff'),
        cursorAccent: v('--bg', '#0d0f0e'),
        selectionBackground: `rgba(${v('--accent-rgb', '92, 190, 255')}, 0.3)`,
    }
}

function shellUrl() {
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
    return `${protocol}://${window.location.host}/api/shell`
}

// One live SSH session in the terminal drawer: xterm.js connected to the
// backend's /shell WebSocket (see the backend's shell.js).
// session: {id, name, login: {user, password, ipAddress}}. The password is
// sent once, when the session starts, and then forgotten.
// onStatus('connecting' | 'open' | 'ended') keeps the drawer's tab up to date.
export default function SshSession({session, active, onStatus}) {
    const containerRef = useRef(null)
    const termRef = useRef(null)
    const fitRef = useRef(null)
    const onStatusRef = useRef(onStatus)
    useEffect(() => { onStatusRef.current = onStatus })

    useEffect(() => {
        const term = new Terminal({
            cursorBlink: true,
            fontFamily: "'JetBrains Mono', 'Cascadia Mono', 'SF Mono', ui-monospace, Consolas, monospace",
            fontSize: 13,
            lineHeight: 1.15,
            scrollback: 5000,
            theme: terminalTheme(),
        })
        const fit = new FitAddon()
        term.loadAddon(fit)
        term.open(containerRef.current)
        termRef.current = term
        fitRef.current = fit

        const fitIfVisible = () => {
            if (containerRef.current?.offsetWidth) {
                try { fit.fit() } catch { /* not laid out yet */ }
            }
        }
        fitIfVisible()

        const {login} = session
        term.write(`\x1b[2mConnecting to ${login.user}@${login.ipAddress}…\x1b[0m\r\n`)
        onStatusRef.current?.('connecting')

        const ws = new WebSocket(shellUrl())
        let ended = false
        const send = (message) => {
            if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
        }
        const end = (text) => {
            if (ended) return
            ended = true
            if (text) term.write(`\r\n${text}\r\n`)
            onStatusRef.current?.('ended')
        }

        ws.onopen = () => {
            send({
                type: 'start',
                token: getToken(),
                user: login.user,
                password: login.password,
                ipAddress: login.ipAddress,
                cols: term.cols,
                rows: term.rows,
            })
            login.password = '' // sent; don't keep it around
            onStatusRef.current?.('open')
        }

        ws.onmessage = (event) => {
            let message
            try {
                message = JSON.parse(event.data)
            } catch {
                return
            }
            if (message.type === 'output') term.write(message.data)
            else if (message.type === 'error') end(`\x1b[31m${message.message}\x1b[0m`)
            else if (message.type === 'exit') end(`\x1b[2m[session ended${message.code ? `, exit code ${message.code}` : ''}]\x1b[0m`)
        }

        ws.onerror = () => end('\x1b[31mCould not reach the Outpost backend.\x1b[0m')
        ws.onclose = () => end('\x1b[2m[disconnected]\x1b[0m')

        const input = term.onData(data => send({type: 'input', data}))
        const resize = term.onResize(({cols, rows}) => send({type: 'resize', cols, rows}))

        // Refit when the drawer is resized or this tab is shown.
        const observer = new ResizeObserver(fitIfVisible)
        observer.observe(containerRef.current)

        return () => {
            observer.disconnect()
            input.dispose()
            resize.dispose()
            ended = true
            ws.close()
            term.dispose()
        }
    }, [session]);

    // Coming into view: fit to the space and take the keyboard.
    useEffect(() => {
        if (!active) return
        const frame = requestAnimationFrame(() => {
            try { fitRef.current?.fit() } catch { /* not laid out yet */ }
            termRef.current?.focus()
        })
        return () => cancelAnimationFrame(frame)
    }, [active]);

    return <div ref={containerRef} className={`ssh-session${active ? '' : ' is-hidden'}`}/>
}
