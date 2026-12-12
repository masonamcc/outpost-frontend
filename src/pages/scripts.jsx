import {useEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {can} from "../scripts/access.js";
import {
    createScript, deleteScript, lastSshUser, listScripts, rememberSshUser, runScript, updateScript,
} from "../scripts/saved-scripts.js";
import {errorMessage} from "../scripts/api.js";
import {processScriptRun} from "../scripts/processors/scriptProcessor.js";
import {Check, ConfirmModal, PasswordInput} from "./user-admin.jsx";

// Write and save shell scripts, and run them on a saved server over SSH.
// "Write scripts" can do everything; "Run scripts" can only pick a saved
// script and run it. The backend checks both (scripts.js).

const NEW_SCRIPT = {
    name: '',
    description: '',
    content: '#!/bin/bash\n# Runs on the server you pick, as the SSH user (or as root with sudo).\n\necho "Hello from $(hostname)"\n',
}

const INDENT = '    '

function sameScript(a, b) {
    return a.name === b.name && a.description === b.description && a.content === b.content
}

// The output without the backend's closing "[exit code: N]" (shown as a status instead).
const withoutExitCode = (output) => output.replace(/\n?\[exit code: \d+\]\s*$/, '')

// Reads a streamed response, calling onProgress with everything so far.
async function readStream(response, onProgress) {
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let output = ''
    while (true) {
        const {done, value} = await reader.read()
        if (done) return output
        output += decoder.decode(value, {stream: true})
        onProgress(output)
    }
}

function ScriptIcon() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 17l6-5-6-5M12 19h8"/>
        </svg>
    )
}

// A textarea where Tab indents (Esc first to Tab out of it).
function CodeEditor({value, onChange, readOnly}) {
    function onKeyDown(e) {
        if (e.key === 'Escape') {
            e.currentTarget.blur()
            return
        }
        if (e.key !== 'Tab' || e.shiftKey || readOnly) return
        e.preventDefault()
        const el = e.currentTarget
        el.setRangeText(INDENT, el.selectionStart, el.selectionEnd, 'end')
        onChange(el.value)
    }

    return (
        <textarea className={'code-editor'} value={value} readOnly={readOnly} spellCheck={false}
                  autoCapitalize={'off'} autoComplete={'off'} aria-label={'Script'}
                  onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown}/>
    )
}

function RunStatus({run}) {
    if (run.running) {
        return (
            <span className={'flex gap-half'} style={{alignItems: 'center'}}>
                <span className={'pending-indicator'}/> Running on {run.serverName}…
            </span>
        )
    }
    const tone = run.result.state === 'ok' ? 'is-good' : run.result.state === 'failed' ? 'is-warn' : 'is-bad'
    return <span className={`script-status ${tone}`}>{run.result.message}</span>
}

export default function Scripts({user, components}) {
    const canEdit = can(user, 'scriptsEdit')

    const [scripts, setScripts] = useState(null)
    const [loadError, setLoadError] = useState('')
    const [selectedId, setSelectedId] = useState(null) // null = a new, unsaved script
    const [draft, setDraft] = useState(canEdit ? NEW_SCRIPT : null)
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const [confirm, setConfirm] = useState(null) // {kind: 'discard', then} | {kind: 'delete'}

    const [serverIp, setServerIp] = useState('')
    const [login, setLogin] = useState(null) // {user, password, sudo} while the run dialog is open
    const [run, setRun] = useState(null) // {running, output, serverName, result}
    const outputRef = useRef(null)

    const servers = (components || []).filter(c => c.ipAddress)
    const server = servers.find(s => s.ipAddress === serverIp)
    const selected = scripts?.find(s => s.id === selectedId) || null
    const dirty = canEdit && draft && (selected ? !sameScript(draft, selected) : !sameScript(draft, NEW_SCRIPT))

    useEffect(() => {
        listScripts()
            .then(list => {
                setScripts(list)
                // People who can only run scripts start on the first one.
                if (!canEdit && list.length) {
                    setSelectedId(list[0].id)
                    setDraft(list[0])
                }
            })
            .catch(err => setLoadError(err.message))
    }, [canEdit])

    // Keep the output scrolled to the newest line while it streams.
    useEffect(() => {
        outputRef.current?.scrollTo(0, outputRef.current.scrollHeight)
    }, [run?.output])

    // Runs `then` now, or after asking if there are unsaved changes.
    function leaveDraft(then) {
        if (dirty) setConfirm({kind: 'discard', then})
        else then()
    }

    function show(script) {
        setSelectedId(script.id)
        setDraft({name: script.name, description: script.description, content: script.content})
        setSaveError('')
    }

    const open = (script) => leaveDraft(() => show(script))

    function startNew() {
        leaveDraft(() => {
            setSelectedId(null)
            setDraft(NEW_SCRIPT)
            setSaveError('')
        })
    }

    const edit = (field) => (value) => setDraft(prev => ({...prev, [field]: value}))

    async function save() {
        setSaving(true)
        setSaveError('')
        try {
            const saved = selected
                ? await updateScript(selected.id, draft)
                : await createScript(draft)
            setScripts(prev => [...prev.filter(s => s.id !== saved.id), saved]
                .sort((a, b) => a.name.localeCompare(b.name, undefined, {sensitivity: 'base'})))
            setSelectedId(saved.id)
            setDraft({name: saved.name, description: saved.description, content: saved.content})
        } catch (err) {
            setSaveError(err.message)
        } finally {
            setSaving(false)
        }
    }

    async function remove() {
        await deleteScript(selected.id)
        setScripts(prev => prev.filter(s => s.id !== selected.id))
        setSelectedId(null)
        setDraft(canEdit ? NEW_SCRIPT : null)
        setConfirm(null)
    }

    function openRun() {
        setLogin({user: lastSshUser(serverIp), password: '', sudo: false})
    }

    async function startRun() {
        const {user: sshUser, password, sudo} = login
        setLogin(null)
        rememberSshUser(server.ipAddress, sshUser.trim())

        // Unchanged saved scripts run by id; anything else runs as typed.
        const what = selected && !dirty ? {scriptId: selected.id} : {content: draft.content}
        const name = server.name || server.ipAddress
        setRun({running: true, output: '', serverName: name, result: null})

        try {
            const response = await runScript(what, {user: sshUser.trim(), password, ipAddress: server.ipAddress}, sudo)
            if (!response.ok) {
                const message = await errorMessage(response, "Couldn't run the script")
                setRun({running: false, output: '', serverName: name, result: {state: 'error', message}})
                return
            }
            const output = await readStream(response, (soFar) => setRun(prev => ({...prev, output: soFar})))
            setRun({running: false, output, serverName: name, result: processScriptRun(output, sudo)})
        } catch (err) {
            const result = {state: 'error', message: `Lost the connection to Outpost: ${err.message}`}
            setRun(prev => ({...prev, running: false, result}))
        }
    }

    const canRunNow = draft?.content?.trim() && server && !run?.running
    const runHint = !draft ? 'Pick a script.'
        : !servers.length ? 'Save a server on the Servers page first.'
        : !server ? 'Pick a server to run it on.'
        : dirty ? 'Runs what\'s in the editor, including unsaved changes.'
        : null

    return (
        <div className={'page'}>
            <div className={'page-header'}>
                <div>
                    <p className={'eyebrow'}>Automation</p>
                    <h1>Scripts</h1>
                </div>
                {canEdit && <button className={'btn-primary'} onClick={startNew}>New script</button>}
            </div>

            <div className={'scripts-layout'}>
                <div className={'card flex-column gap-half scripts-list'}>
                    <h3>Saved scripts</h3>
                    {loadError && <p className={'auth-error'}>Couldn't load scripts: {loadError}</p>}
                    {!scripts && !loadError && <span className={'skeleton'}/>}
                    {scripts && !scripts.length &&
                        <p className={'stat-detail'}>
                            {canEdit ? 'None yet. Write one and press Save.' : 'None yet. Ask someone who can write scripts to add one.'}
                        </p>}
                    {canEdit && !selected && draft &&
                        <button type={'button'} className={'script-item is-selected'}>
                            <span className={'script-item-name'}><ScriptIcon/>{draft.name.trim() || 'New script'}</span>
                            <span className={'stat-detail'}>Not saved yet</span>
                        </button>}
                    {scripts?.map(script => (
                        <button type={'button'} key={script.id} onClick={() => open(script)}
                                className={`script-item${script.id === selectedId ? ' is-selected' : ''}`}>
                            <span className={'script-item-name'}>
                                <ScriptIcon/>{script.name}{script.id === selectedId && dirty ? ' •' : ''}
                            </span>
                            {script.description && <span className={'stat-detail'}>{script.description}</span>}
                        </button>
                    ))}
                </div>

                <div className={'flex-column gap-1 scripts-main'}>
                    {draft &&
                        <div className={'card flex-column gap-1 form-grid'}>
                            {canEdit ?
                                <div className={'grid has-2-col gap-1'}>
                                    <label>
                                        Name
                                        <input value={draft.name} placeholder={'e.g. Update packages'} maxLength={80}
                                               onChange={(e) => edit('name')(e.target.value)}/>
                                    </label>
                                    <label>
                                        Description
                                        <input value={draft.description} placeholder={'Optional'} maxLength={300}
                                               onChange={(e) => edit('description')(e.target.value)}/>
                                    </label>
                                </div>
                                :
                                <div>
                                    <h3>{draft.name}</h3>
                                    {draft.description && <p className={'stat-detail'}>{draft.description}</p>}
                                </div>
                            }

                            <CodeEditor value={draft.content} onChange={edit('content')} readOnly={!canEdit}/>

                            {canEdit &&
                                <div className={'flex space-between gap-half scripts-toolbar'}>
                                    <span className={'stat-detail'}>
                                        {selected
                                            ? `Saved by ${selected.updatedBy} · ${new Date(selected.updatedAt).toLocaleString()}`
                                            : 'Tab indents · Esc, then Tab, leaves the editor'}
                                    </span>
                                    <div className={'flex gap-half'}>
                                        {selected && <button className={'warning'} onClick={() => setConfirm({kind: 'delete'})}>Delete</button>}
                                        {selected && dirty && <button onClick={() => show(selected)}>Undo changes</button>}
                                        <button className={'btn-primary'} onClick={save}
                                                disabled={saving || !dirty || !draft.name.trim() || !draft.content.trim()}>
                                            {saving ? 'Saving…' : selected ? 'Save changes' : 'Save'}
                                        </button>
                                    </div>
                                </div>}
                            {saveError && <p className={'auth-error'}>{saveError}</p>}
                        </div>
                    }

                    {draft &&
                        <div className={'card flex-column gap-1'}>
                            <div className={'flex gap-half scripts-run-row'}>
                                <select value={serverIp} onChange={(e) => setServerIp(e.target.value)}
                                        aria-label={'Server to run on'} disabled={!servers.length}>
                                    <option value={''}>{servers.length ? 'Pick a server…' : 'No saved servers'}</option>
                                    {servers.map(s => (
                                        <option key={s.id ?? s.ipAddress} value={s.ipAddress}>
                                            {s.name} ({s.ipAddress})
                                        </option>
                                    ))}
                                </select>
                                <button className={'btn-primary'} onClick={openRun} disabled={!canRunNow}>
                                    {run?.running ? 'Running…' : 'Run'}
                                </button>
                            </div>
                            {runHint && <p className={'stat-detail'}>{runHint}</p>}

                            {run &&
                                <div className={'flex-column gap-half'}>
                                    <div className={'flex space-between'} style={{alignItems: 'center'}}>
                                        <RunStatus run={run}/>
                                        {!run.running &&
                                            <button className={'btn-ghost button-small'} onClick={() => setRun(null)}>Clear</button>}
                                    </div>
                                    {(run.output || run.running) &&
                                        <pre ref={outputRef} className={'script-output'}>{withoutExitCode(run.output)}</pre>}
                                </div>}
                        </div>
                    }
                </div>
            </div>

            {login && createPortal(
                <div className={'modal'} onClick={() => setLogin(null)}>
                    <form className={'modal-content flex-column gap-1'} onClick={(e) => e.stopPropagation()}
                          onSubmit={(e) => { e.preventDefault(); startRun() }}>
                        <div className={'flex space-between'} style={{alignItems: 'center'}}>
                            <h3>Run {draft.name.trim() || 'script'} on {server.name}</h3>
                            <button type={'button'} className={'btn-ghost button-small'} onClick={() => setLogin(null)}>✕</button>
                        </div>
                        <p className={'stat-detail'}>
                            Log in to {server.ipAddress} over SSH. The password is only used for this run.
                        </p>
                        <input value={login.user} placeholder={'SSH user'} autoFocus={!login.user}
                               autoCapitalize={'off'} autoComplete={'off'}
                               onChange={(e) => setLogin({...login, user: e.target.value})}/>
                        <PasswordInput value={login.password} placeholder={'Password'} autoFocus={!!login.user}
                                       onChange={(password) => setLogin({...login, password})}/>
                        <div className={'flex gap-half'} style={{alignItems: 'center'}}>
                            <Check checked={login.sudo} label={'Run with sudo'}
                                   onChange={(sudo) => setLogin({...login, sudo})}/>
                            <span onClick={() => setLogin({...login, sudo: !login.sudo})}>
                                Run as root with sudo <span className={'stat-detail'}>(uses the same password)</span>
                            </span>
                        </div>
                        <div className={'flex gap-half'} style={{justifyContent: 'flex-end'}}>
                            <button type={'button'} onClick={() => setLogin(null)}>Cancel</button>
                            <button type={'submit'} className={'btn-primary'} disabled={!login.user.trim()}>Run</button>
                        </div>
                    </form>
                </div>,
                document.body
            )}

            {confirm?.kind === 'discard' &&
                <ConfirmModal title={'Discard changes?'} confirmLabel={'Discard'}
                              onCancel={() => setConfirm(null)}
                              onConfirm={() => { setConfirm(null); confirm.then() }}>
                    <p>The changes to {draft.name.trim() || 'this script'} haven't been saved.</p>
                </ConfirmModal>}

            {confirm?.kind === 'delete' &&
                <ConfirmModal title={`Delete ${selected.name}?`} confirmLabel={'Delete'}
                              onCancel={() => setConfirm(null)} onConfirm={remove}>
                    <p>This removes it for everyone. It can't be undone.</p>
                </ConfirmModal>}
        </div>
    )
}
