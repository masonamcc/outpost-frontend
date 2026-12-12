import {NavLink} from "react-router";
import '../styles/navbar-styles.css'
import Logo from "./logo.jsx";
import UpdateNotice, {REFRESH_EVENT} from "./update-notice.jsx";
import {can, canSeeServers} from "../scripts/access.js";

const VERSION = import.meta.env.VITE_OUTPOST_VERSION
const BUILT = new Date(import.meta.env.VITE_OUTPOST_BUILT).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
})

// `features`: shown only to users with one of them; `show`: a check of its own.
const LINKS = [
    {to: '/', label: 'Home', end: true},
    {to: '/settings', label: 'Settings'},
    {to: '/servers', label: 'Servers', show: canSeeServers},
    {to: '/scripts', label: 'Scripts', features: ['scripts', 'scriptsEdit']},
]

function Navbar({user, onSignOut, onRefresh, refreshing}) {
    function refresh() {
        onRefresh()
        window.dispatchEvent(new Event(REFRESH_EVENT)) // also re-checks for updates
    }

    async function toggleFullscreen() {
        const el = document.documentElement
        try {
            if (!document.fullscreenElement && !document.webkitFullscreenElement) {
                if (el.requestFullscreen) await el.requestFullscreen()
                else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen()
            } else {
                if (document.exitFullscreen) await document.exitFullscreen()
                else if (document.webkitExitFullscreen) document.webkitExitFullscreen()
            }
        } catch (err) {
            console.error('Fullscreen failed:', err)
        }
    }

    return (
        <header className={'navbar'}>
            <div className={'navbar-inner'}>
                <div className={'navbar-brand'}>
                    <Logo/>
                    <span>OUTPOST</span>
                    {VERSION && <span className={'navbar-version'} title={`Outpost v${VERSION}, built ${BUILT}`}>v{VERSION}</span>}
                </div>

                <nav className={'navbar-links'}>
                    {LINKS.filter(link => (!link.features || can(user, ...link.features)) && (!link.show || link.show(user))).map(link => (
                        <NavLink
                            key={link.to}
                            to={link.to}
                            end={link.end}
                            className={({isActive}) => 'nav-link' + (isActive ? ' active' : '')}
                        >{link.label}</NavLink>
                    ))}
                </nav>

                <div className={'navbar-actions'}>
                    {can(user, 'updates') && <UpdateNotice/>}
                    <button className={'btn-ghost navbar-fullscreen'} onClick={toggleFullscreen}>Fullscreen</button>
                    <button className={'btn-ghost'} onClick={refresh} disabled={refreshing}>
                        {refreshing ? 'Refreshing…' : 'Refresh'}
                    </button>
                    <div className={'navbar-user'}>
                        <span className={'avatar'}>{user?.username?.[0]}</span>
                        <span className={'navbar-username'}>{user?.username}</span>
                    </div>
                    <button onClick={onSignOut}>Sign out</button>
                </div>
            </div>
        </header>
    )
}

export default Navbar
