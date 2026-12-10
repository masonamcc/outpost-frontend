function Settings({user, onSignOut}) {

    return (
        <div className={'page'}>
            <div className={'page-header'}>
                <div>
                    <p className={'eyebrow'}>Preferences</p>
                    <h1>Settings</h1>
                </div>
            </div>

            <div className={'card card-row'}>
                <div>
                    <h2 className={'card-title'}>Account</h2>
                    <p>Signed in as <strong style={{color: 'var(--text-h)'}}>{user}</strong></p>
                </div>
                <button onClick={onSignOut}>Sign out</button>
            </div>
        </div>
    )
}

export default Settings
