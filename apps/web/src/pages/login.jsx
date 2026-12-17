import {useEffect, useState} from "react";
import {getAuthStatus, register, signIn} from "../scripts/api.js";
import Logo from "../constants/logo.jsx";

function Brand() {
    return (
        <div className={'auth-brand'}>
            <Logo size={26}/>
            <span>OUTPOST</span>
        </div>
    )
}

// Shown when nobody is signed in. If no account exists yet (fresh install),
// it asks the user to create the owner account instead.
function Login({onSignedIn}) {

    const [setupRequired, setSetupRequired] = useState(null) // null = still checking
    const [loadError, setLoadError] = useState('')
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')
    const [setupCode, setSetupCode] = useState('')
    const [error, setError] = useState('')
    const [submitting, setSubmitting] = useState(false)

    function fetchStatus() {
        return getAuthStatus()
            .then(status => setSetupRequired(status.setupRequired))
            .catch(e => {
                console.error('getAuthStatus error', e)
                setLoadError("Can't reach the Outpost backend. Make sure it's running.")
            })
    }

    function loadStatus() {
        setLoadError('')
        return fetchStatus()
    }

    useEffect(() => {
        fetchStatus()
    }, []);

    async function handleSubmit(e) {
        e.preventDefault()
        setError('')

        if (setupRequired && password !== confirmPassword) {
            setError('Passwords do not match.')
            return
        }

        setSubmitting(true)
        try {
            const name = setupRequired
                ? await register(username, password, setupCode)
                : await signIn(username, password)
            onSignedIn(name)
        } catch (e) {
            setError(e.message)
            // Someone else may have created the account in the meantime.
            if (setupRequired) loadStatus()
        } finally {
            setSubmitting(false)
        }
    }

    if (loadError) {
        return (
            <div className={'auth-page'}>
                <div className={'card auth-card'}>
                    <Brand/>
                    <p className={'auth-error'}>{loadError}</p>
                    <button onClick={loadStatus}>Try again</button>
                </div>
            </div>
        )
    }

    if (setupRequired === null) {
        return <div className={'auth-page'}><p className={'auth-loading'}>Loading…</p></div>
    }

    return (
        <div className={'auth-page'}>
            <form className={'card auth-card'} onSubmit={handleSubmit}>
                <Brand/>
                <div className={'auth-heading'}>
                    <h1>{setupRequired ? 'Set up Outpost' : 'Welcome back'}</h1>
                    <p>
                        {setupRequired
                            ? 'Create the account you will use to sign in to Outpost.'
                            : 'Sign in to manage your server.'}
                    </p>
                </div>

                {setupRequired && (
                    <label>
                        Setup code
                        <input
                            value={setupCode}
                            onChange={(e) => setSetupCode(e.target.value)}
                            className={'auth-code-input'}
                            placeholder={'XXXX-XXXX-XXXX'}
                            autoComplete={'off'}
                            autoCapitalize={'characters'}
                            spellCheck={false}
                            autoFocus
                            required
                        />
                        <small className={'auth-hint'}>
                            Shown at the end of the install. To see it again, run{' '}
                            <code>sudo cat /opt/outpost/data/setup-code</code> on the server.
                        </small>
                    </label>
                )}

                <label>
                    Username
                    <input
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        autoComplete={'username'}
                        autoFocus={!setupRequired}
                        required
                    />
                </label>

                <label>
                    Password
                    <input
                        type={'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete={setupRequired ? 'new-password' : 'current-password'}
                        minLength={setupRequired ? 8 : undefined}
                        required
                    />
                </label>

                {setupRequired && (
                    <label>
                        Confirm password
                        <input
                            type={'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            autoComplete={'new-password'}
                            required
                        />
                    </label>
                )}

                {error && <p className={'auth-error'}>{error}</p>}

                <button type={'submit'} className={'btn-primary'} disabled={submitting}>
                    {submitting ? 'Please wait…' : setupRequired ? 'Create account' : 'Sign in'}
                </button>
            </form>
        </div>
    )
}

export default Login
