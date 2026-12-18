import {useEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {applyUpdate, getUpdateStatus} from "../scripts/update-scripts.js";

const CHECK_EVERY_MS = 30 * 60 * 1000
const POLL_MS = 3000
const GIVE_UP_MS = 10 * 60 * 1000

const SERVICE_NAMES = {frontend: 'Dashboard', backend: 'Server'}

function formatDate(iso) {
    if (!iso) return null
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return null
    return date.toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})
}

function buildLabel(build) {
    if (!build) return 'unknown'
    const parts = []
    if (build.version && build.version !== '0.0.0') parts.push(`v${build.version}`)
    if (build.revision) parts.push(build.revision.slice(0, 7))
    const built = formatDate(build.created)
    if (built) parts.push(`built ${built}`)
    return parts.join(' · ') || 'unknown'
}

// Both images are built from the one repo, so their changes are one list.
// Commits in both are shown once; versions come from the dashboard's image
// when it has an update (its version is the one in the navbar).
function combineImages(images) {
    const updated = images.filter(image => image.updateAvailable)
    const shown = updated.find(image => image.service === 'frontend') || updated[0]

    const changes = []
    const seen = new Set()
    // The longest list first, so the order is the fullest history's.
    for (const image of [...updated].sort((a, b) => (b.changes?.length || 0) - (a.changes?.length || 0))) {
        for (const change of image.changes || []) {
            if (seen.has(change.sha)) continue
            seen.add(change.sha)
            changes.push(change)
        }
    }

    return {
        updateAvailable: updated.length > 0,
        current: shown?.current,
        latest: shown?.latest,
        changes,
        notes: [...new Set(updated.map(image => image.note).filter(Boolean))],
        uncommitted: [...new Set(updated.flatMap(image => image.latest?.uncommitted || []))],
        errors: images.filter(image => image.error),
    }
}

function AllChanges({images}) {
    const all = combineImages(images)

    return (
        <section className={'update-image'}>
            <div className={'update-image-header'}>
                <h4>Carrier</h4>
                {all.errors.length > 0 && !all.updateAvailable
                    ? <span className={'status-badge offline'}>Couldn't check</span>
                    : all.updateAvailable
                        ? <span className={'discover-tag'}>New version</span>
                        : <span className={'status-badge online'}>Up to date</span>}
            </div>

            {all.errors.map(image => (
                <p key={image.service} className={'stat-detail'}>
                    Couldn't check the {(SERVICE_NAMES[image.service] || image.service).toLowerCase()}: {image.error}
                </p>
            ))}

            {all.updateAvailable && <>
                <p className={'update-versions stat-detail'}>
                    <span>Yours: {buildLabel(all.current)}</span>
                    <span>New: {buildLabel(all.latest)}</span>
                </p>

                {all.changes.length > 0 && (
                    <ul className={'update-changes'}>
                        {all.changes.map(change => (
                            <li key={change.sha}>
                                <span className={'mono update-sha'}>{change.sha}</span>
                                <span className={'update-subject'}>{change.subject}</span>
                                {change.date && <span className={'stat-detail update-date'}>{change.date}</span>}
                            </li>
                        ))}
                    </ul>
                )}

                {all.notes.map(note => <p key={note} className={'stat-detail'}>{note}</p>)}

                {all.uncommitted.length > 0 && (
                    <details className={'update-uncommitted'}>
                        <summary className={'stat-detail'}>
                            Uncommitted changes in {all.uncommitted.length} file{all.uncommitted.length === 1 ? '' : 's'}
                        </summary>
                        <ul>
                            {all.uncommitted.map(file => <li key={file} className={'mono'}>{file}</li>)}
                        </ul>
                    </details>
                )}
            </>}
        </section>
    )
}

// Navbar button that appears when a newer Carrier image is on Docker Hub. It
// opens the list of changes, and "Update now" has the server pull the new
// images and restart Carrier, then reloads this page once it's back.
// The navbar's Refresh button fires this so the update check runs again too.
export const REFRESH_EVENT = 'carrier:refresh'

function UpdateNotice() {
    const [status, setStatus] = useState(null)
    const [open, setOpen] = useState(false)
    // review -> starting -> updating -> done | failed
    const [phase, setPhase] = useState('review')
    const [message, setMessage] = useState('')
    const [log, setLog] = useState('')
    const startedAt = useRef(0)

    async function check(force = false) {
        try {
            const next = await getUpdateStatus(force)
            setStatus(next)
            return next
        } catch (err) {
            console.warn('Update check:', err.message)
            return null
        }
    }

    // Check on load and every 30 minutes. If an update is already running (e.g.
    // the page was reloaded mid-update), pick it up.
    useEffect(() => {
        let cancelled = false
        async function run() {
            const next = await check(true) // a fresh look at Docker Hub on every page load
            if (!cancelled && next?.update?.state === 'running') {
                startedAt.current = Date.now()
                setPhase('updating')
                setMessage('An update is in progress…')
                setOpen(true)
            }
        }
        run()
        const timer = window.setInterval(() => check(), CHECK_EVERY_MS)
        const onRefresh = () => check(true)
        window.addEventListener(REFRESH_EVENT, onRefresh)
        return () => {
            cancelled = true
            window.clearInterval(timer)
            window.removeEventListener(REFRESH_EVENT, onRefresh)
        }
    }, []);

    // While updating, poll until the server reports the result. The backend
    // goes away for a while as its container is replaced; that's expected.
    useEffect(() => {
        if (phase !== 'updating') return
        let cancelled = false
        let sawRestart = false

        async function poll() {
            if (cancelled) return
            if (Date.now() - startedAt.current > GIVE_UP_MS) {
                setPhase('failed')
                setMessage('The update is taking longer than expected. Check the server, then refresh this page.')
                return
            }
            let next = null
            let backWithoutUpdates = false
            try {
                next = await getUpdateStatus()
            } catch (err) {
                // 404: Carrier is back, but its new version has no update
                // feature (e.g. rolled back to an older image). Still done.
                if (err.status === 404 && sawRestart) backWithoutUpdates = true
                sawRestart = true
                setMessage('Restarting Carrier…')
            }
            if (cancelled) return
            if (backWithoutUpdates) {
                setPhase('done')
                setMessage('Updated. Reloading…')
                window.setTimeout(() => window.location.reload(), 1200)
                return
            }

            const state = next?.update?.state
            if (state === 'failed') {
                setPhase('failed')
                setMessage('The update didn\'t finish. Carrier is still running the old version.')
                setLog(next.update.log || '')
                return
            }
            if (state === 'finished' || (sawRestart && next && !next.updateAvailable)) {
                setPhase('done')
                setMessage('Updated. Reloading…')
                window.setTimeout(() => window.location.reload(), 1200)
                return
            }
            if (next && !sawRestart) setMessage('Downloading the new version…')
            window.setTimeout(poll, POLL_MS)
        }

        const timer = window.setTimeout(poll, POLL_MS)
        return () => {
            cancelled = true
            window.clearTimeout(timer)
        }
    }, [phase]);

    async function startUpdate() {
        setPhase('starting')
        setLog('')
        try {
            await applyUpdate()
            startedAt.current = Date.now()
            setMessage('Starting the update…')
            setPhase('updating')
        } catch (err) {
            setPhase('failed')
            setMessage(err.message)
        }
    }

    async function openReview() {
        setPhase('review')
        setMessage('')
        setOpen(true)
        await check(true) // make sure the list is current
    }

    const busy = phase === 'starting' || phase === 'updating' || phase === 'done'

    function close() {
        if (!busy) setOpen(false)
    }

    useEffect(() => {
        if (!open) return
        const onKeyDown = (e) => { if (e.key === 'Escape' && !busy) setOpen(false) }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [open, busy]);

    if (!status?.supported) return null
    if (!status.updateAvailable && !open && phase !== 'updating') return null

    const images = status.images || []

    return (
        <>
            <button className={'update-pill'} onClick={openReview} title={'A newer version of Carrier is available'}>
                <span className={'update-dot'}/>
                <span className={'update-pill-text'}>{phase === 'updating' ? 'Updating…' : 'Update available'}</span>
            </button>

            {open && createPortal(
                <div className={'modal'} onClick={close}>
                    <div className={'modal-content update-modal flex-column gap-1'} onClick={(e) => e.stopPropagation()}
                         role={'dialog'} aria-modal={'true'} aria-labelledby={'update-title'}>
                        <div className={'flex space-between'} style={{alignItems: 'center'}}>
                            <h2 id={'update-title'}>
                                {busy ? 'Updating Carrier' : phase === 'failed' ? 'Update problem' : status.updateAvailable ? 'Update available' : 'Carrier is up to date'}
                            </h2>
                            {!busy && <button className={'button-small'} onClick={close}>Close</button>}
                        </div>

                        {phase === 'review' && <>
                            <p className={'stat-detail'}>Here's what changed since the version you're running.</p>
                            <AllChanges images={images}/>
                            <p className={'stat-detail'}>
                                Updating restarts Carrier, which takes about a minute. Your account and saved data are kept,
                                and this page reloads by itself when it's done.
                            </p>
                            <div className={'flex gap-half'} style={{justifyContent: 'flex-end'}}>
                                <button onClick={close}>Not now</button>
                                <button className={'btn-primary'} onClick={startUpdate} disabled={!status.updateAvailable}>
                                    Update now
                                </button>
                            </div>
                        </>}

                        {busy && (
                            <div className={'update-progress'}>
                                {/* An SVG ring + arc: a CSS border spinner shows a light seam where its colors meet as it turns. */}
                                <svg className={'update-spinner'} viewBox={'0 0 20 20'} aria-hidden={'true'}>
                                    <circle className={'update-spinner-track'} cx={'10'} cy={'10'} r={'8'}/>
                                    <circle className={'update-spinner-arc'} cx={'10'} cy={'10'} r={'8'} pathLength={'100'}/>
                                </svg>
                                <span>{message || 'Starting the update…'}</span>
                            </div>
                        )}

                        {phase === 'failed' && <>
                            <p className={'warning'}>{message}</p>
                            {log && <pre className={'update-log'}>{log}</pre>}
                            <div className={'flex gap-half'} style={{justifyContent: 'flex-end'}}>
                                <button onClick={openReview}>Back</button>
                                <button className={'btn-primary'} onClick={startUpdate}>Try again</button>
                            </div>
                        </>}
                    </div>
                </div>,
                document.body
            )}
        </>
    )
}

export default UpdateNotice
