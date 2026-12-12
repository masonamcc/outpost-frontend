import UserAdmin from "./user-admin.jsx";

function Settings({user, refreshUser, onSignOut}) {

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
                    <p>Signed in as <strong style={{color: 'var(--text-h)'}}>{user.username}</strong></p>
                    <p className={'stat-detail'}>
                        {user.groups.length ? `Groups: ${user.groups.join(', ')}` : "You're not in any groups yet. Ask an admin for access."}
                    </p>
                </div>
                <button onClick={onSignOut}>Sign out</button>
            </div>

            {user.isAdmin && <UserAdmin user={user} refreshUser={refreshUser}/>}
        </div>
    )
}

export default Settings
