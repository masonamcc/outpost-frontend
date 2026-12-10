import {NavLink} from "react-router";
import '../styles/navbar-styles.css'
import Logo from "./logo.jsx";

const LINKS = [
    {to: '/', label: 'Home', end: true},
    {to: '/settings', label: 'Settings'},
    {to: '/servers', label: 'Servers'},
]

function Navbar({user, onSignOut, onRefresh, refreshing}) {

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
                </div>

                <nav className={'navbar-links'}>
                    {LINKS.map(link => (
                        <NavLink
                            key={link.to}
                            to={link.to}
                            end={link.end}
                            className={({isActive}) => 'nav-link' + (isActive ? ' active' : '')}
                        >{link.label}</NavLink>
                    ))}
                </nav>

                <div className={'navbar-actions'}>
                    <button className={'btn-ghost navbar-fullscreen'} onClick={toggleFullscreen}>Fullscreen</button>
                    <button className={'btn-ghost'} onClick={onRefresh} disabled={refreshing}>
                        {refreshing ? 'Refreshing…' : 'Refresh'}
                    </button>
                    <div className={'navbar-user'}>
                        <span className={'avatar'}>{user?.[0]}</span>
                        <span className={'navbar-username'}>{user}</span>
                    </div>
                    <button onClick={onSignOut}>Sign out</button>
                </div>
            </div>
        </header>
    )
}

export default Navbar
