import {useState} from "react";
import UserAdmin from "./user-admin.jsx";
import {THEMES, getTheme, setTheme} from "../scripts/theme.js";

// Kept per browser, not per account.
function Appearance() {
    const [theme, setCurrent] = useState(getTheme)
    function pick(key) {
        setTheme(key)
        setCurrent(key)
    }
    return (
        <div className={'card flex-column gap-1'}>
            <div>
                <h2 className={'card-title'}>Appearance</h2>
                <p className={'stat-detail'}>Saved in this browser only.</p>
            </div>
            <div className={'theme-options'} role={'radiogroup'} aria-label={'Theme'}>
                {THEMES.map(t => (
                    <button key={t.key} type={'button'} role={'radio'} aria-checked={theme === t.key}
                            className={`theme-option${theme === t.key ? ' is-active' : ''}`}
                            onClick={() => pick(t.key)}>
                        <span className={'theme-swatch'} aria-hidden={'true'}>
                            {t.swatch.map((color, i) => <span key={i} style={{background: color}}/>)}
                        </span>
                        <span className={'theme-option-name'}>{t.label}</span>
                        <span className={'stat-detail'}>{t.description}</span>
                    </button>
                ))}
            </div>
        </div>
    )
}

function Settings({user, refreshUser, onSignOut}) {

    return (
        <div className={'page'}>
            <div className={'card card-row'}>
                <div>
                    <h2 className={'card-title'}>Account</h2>
                    <p>Signed in as <strong style={{color: 'var(--text-h)'}}>{user.username}</strong></p>
                    <p className={'stat-detail'}>
                        {user.groups.length ? `Groups: ${user.groups.join(', ')}` : "You're not in any groups yet. Ask an admin for access."}
                    </p>
                </div>
                <button onClick={onSignOut}>Sign out</button>
            </div>

            <Appearance/>

            {user.isAdmin && <UserAdmin user={user} refreshUser={refreshUser}/>}
        </div>
    )
}

export default Settings
