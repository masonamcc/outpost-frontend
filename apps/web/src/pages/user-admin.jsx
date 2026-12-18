import {useEffect, useState} from "react";
import {createPortal} from "react-dom";
import {setToken} from "../scripts/api.js";
import {
    createGroup, createUser, deleteGroup, deleteUser, listGroups, listUsers, revokeSessions, updateGroup, updateUser,
} from "../scripts/admin-scripts.js";

// The Users and Groups pages, for admins: accounts, the groups they're in,
// and which features each group can use. The backend enforces all of this (access.js); this is
// just the editor.

const ADMIN_GROUP = 'admins'
const MIN_PASSWORD = 8

// A tappable on/off box (big enough for a touch screen).
export function Check({checked, onChange, disabled, label}) {
    return (
        <button type={'button'} role={'checkbox'} aria-checked={checked} aria-label={label} title={label}
                className={`access-check${checked ? ' is-on' : ''}`} disabled={disabled}
                onClick={() => onChange(!checked)}>
            <svg viewBox={'0 0 16 16'} aria-hidden={'true'}>
                <path d={'M3.5 8.5l3 3 6-7'}/>
            </svg>
        </button>
    )
}

// Group chips to pick from; `value` is a list of group ids.
function GroupPicker({groups, value, onChange, disabled}) {
    if (!groups.length) return <p className={'stat-detail'}>No groups yet.</p>
    return (
        <div className={'group-picker'}>
            {groups.map(group => {
                const on = value.includes(group.id)
                return (
                    <button key={group.id} type={'button'} aria-pressed={on} disabled={disabled}
                            className={`group-chip${on ? ' is-on' : ''}`}
                            onClick={() => onChange(on ? value.filter(id => id !== group.id) : [...value, group.id])}>
                        {group.name}
                    </button>
                )
            })}
        </div>
    )
}

export function PasswordInput({value, onChange, placeholder, autoFocus}) {
    const [show, setShow] = useState(false)
    return (
        <div className={'password-input'}>
            <input type={show ? 'text' : 'password'} value={value} placeholder={placeholder} autoFocus={autoFocus}
                   autoComplete={'new-password'} onChange={(e) => onChange(e.target.value)}/>
            <button type={'button'} className={'btn-ghost button-small'} onClick={() => setShow(!show)}>
                {show ? 'Hide' : 'Show'}
            </button>
        </div>
    )
}

export function ConfirmModal({title, children, confirmLabel, onConfirm, onCancel}) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    async function confirm() {
        setBusy(true)
        setError('')
        try {
            await onConfirm()
        } catch (err) {
            setError(err.message)
            setBusy(false)
        }
    }
    return createPortal(
        <div className={'modal'} onClick={onCancel}>
            <div className={'modal-content flex-column gap-1'} onClick={(e) => e.stopPropagation()}>
                <h3>{title}</h3>
                <div>{children}</div>
                {error && <p className={'auth-error'}>{error}</p>}
                <div className={'flex gap-half'} style={{justifyContent: 'flex-end'}}>
                    <button onClick={onCancel} disabled={busy}>Cancel</button>
                    <button className={'warning'} onClick={confirm} disabled={busy}>{busy ? 'Working…' : confirmLabel}</button>
                </div>
            </div>
        </div>,
        document.body
    )
}

// ---------- users ----------

function NewUserForm({groups, onCreated, onCancel}) {
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [groupIds, setGroupIds] = useState(() => groups.some(g => g.id === 'users') ? ['users'] : [])
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    async function submit(e) {
        e.preventDefault()
        if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) {
            setError('Usernames are 3-32 characters: letters, numbers, "_", "." or "-".')
            return
        }
        if (password.length < MIN_PASSWORD) {
            setError(`Passwords need at least ${MIN_PASSWORD} characters.`)
            return
        }
        setBusy(true)
        setError('')
        try {
            await createUser({username, password, groups: groupIds})
            onCreated()
        } catch (err) {
            setError(err.message)
            setBusy(false)
        }
    }

    return (
        <form className={'user-form fade-in'} onSubmit={submit}>
            <div className={'grid has-2-col gap-1 form-grid'}>
                <label>
                    Username
                    <input value={username} autoFocus autoComplete={'off'} placeholder={'e.g. alex'}
                           onChange={(e) => setUsername(e.target.value.trim())}/>
                </label>
                <label>
                    Password
                    <PasswordInput value={password} onChange={setPassword} placeholder={`At least ${MIN_PASSWORD} characters`}/>
                </label>
            </div>
            <div className={'flex-column gap-half'}>
                <span className={'user-form-label'}>Groups</span>
                <GroupPicker groups={groups} value={groupIds} onChange={setGroupIds}/>
            </div>
            {error && <p className={'auth-error'}>{error}</p>}
            <div className={'flex gap-half'} style={{justifyContent: 'flex-end'}}>
                <button type={'button'} onClick={onCancel} disabled={busy}>Cancel</button>
                <button type={'submit'} className={'btn-primary'} disabled={busy}>{busy ? 'Creating…' : 'Create user'}</button>
            </div>
        </form>
    )
}

function UserRow({account, me, groups, onChanged, onDelete, onRevoke}) {
    const [editing, setEditing] = useState(false)
    const [groupIds, setGroupIds] = useState(account.groups)
    const [password, setPassword] = useState('')
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const isMe = account.username === me.username

    function startEditing() {
        setGroupIds(account.groups)
        setPassword('')
        setError('')
        setNotice('')
        setEditing(true)
    }

    async function saveChanges() {
        const changes = {}
        if ([...groupIds].sort().join() !== [...account.groups].sort().join()) changes.groups = groupIds
        if (password) {
            if (password.length < MIN_PASSWORD) {
                setError(`Passwords need at least ${MIN_PASSWORD} characters.`)
                return
            }
            changes.password = password
        }
        if (!Object.keys(changes).length) {
            setEditing(false)
            return
        }
        if (isMe && changes.groups && !changes.groups.includes(ADMIN_GROUP) && account.groups.includes(ADMIN_GROUP)
            && !window.confirm("Remove yourself from Admins? You won't be able to manage users anymore.")) {
            return
        }
        setBusy(true)
        setError('')
        try {
            const result = await updateUser(account.username, changes)
            if (result.token) setToken(result.token) // own password changed: keep this session
            setEditing(false)
            setNotice(changes.password
                ? (isMe ? 'Password changed.' : 'Password changed. They have been signed out everywhere.')
                : 'Saved.')
            await onChanged({self: isMe})
        } catch (err) {
            setError(err.message)
        }
        setBusy(false)
    }

    const groupNames = account.groups.map(id => groups.find(g => g.id === id)?.name).filter(Boolean)

    return (
        <div className={'user-row'}>
            <div className={'user-row-main'}>
                <span className={'avatar'}>{account.username[0]}</span>
                <div className={'user-row-name'}>
                    <span>{account.username}{isMe && <span className={'stat-detail'}> (you)</span>}</span>
                    <span className={'user-row-groups'}>
                        {groupNames.length
                            ? groupNames.map(name => <span key={name} className={'group-tag'}>{name}</span>)
                            : <span className={'stat-detail'}>No groups: can only sign in</span>}
                    </span>
                </div>
                {!editing &&
                    <div className={'flex gap-half'}>
                        <button className={'button-small'} onClick={startEditing}>Edit</button>
                        {!isMe && <button className={'button-small'} onClick={() => onRevoke(account)}>Revoke sessions</button>}
                        {!isMe && <button className={'button-small warning'} onClick={() => onDelete(account)}>Delete</button>}
                    </div>}
            </div>

            {notice && !editing && <p className={'user-row-notice'}>{notice}</p>}

            {editing &&
                <div className={'user-form fade-in'}>
                    <div className={'flex-column gap-half'}>
                        <span className={'user-form-label'}>Groups</span>
                        <GroupPicker groups={groups} value={groupIds} onChange={setGroupIds} disabled={busy}/>
                    </div>
                    <label className={'flex-column gap-half'}>
                        <span className={'user-form-label'}>New password <span className={'stat-detail'}>(leave empty to keep it)</span></span>
                        <PasswordInput value={password} onChange={setPassword} placeholder={'New password'}/>
                    </label>
                    {error && <p className={'auth-error'}>{error}</p>}
                    <div className={'flex gap-half'} style={{justifyContent: 'flex-end'}}>
                        <button onClick={() => setEditing(false)} disabled={busy}>Cancel</button>
                        <button className={'btn-primary'} onClick={saveChanges} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
                    </div>
                </div>}
        </div>
    )
}

// ---------- group features ----------

function GroupAccess({features, groups, onChanged, onDeleteGroup}) {
    const [saving, setSaving] = useState(null) // `${groupId}:${feature}`
    const [error, setError] = useState('')
    const [adding, setAdding] = useState(false)
    const [newName, setNewName] = useState('')
    const [renaming, setRenaming] = useState(null) // {id, name}

    async function toggle(group, feature, on) {
        const permissions = on ? [...group.permissions, feature] : group.permissions.filter(p => p !== feature)
        setSaving(`${group.id}:${feature}`)
        setError('')
        try {
            await updateGroup(group.id, {permissions})
            await onChanged()
        } catch (err) {
            setError(err.message)
        }
        setSaving(null)
    }

    async function setAll(group, on) {
        setSaving(`${group.id}:*`)
        setError('')
        try {
            await updateGroup(group.id, {permissions: on ? features.map(f => f.key) : []})
            await onChanged()
        } catch (err) {
            setError(err.message)
        }
        setSaving(null)
    }

    async function addGroup(e) {
        e.preventDefault()
        if (!newName.trim()) return
        setError('')
        try {
            await createGroup({name: newName.trim(), permissions: []})
            setNewName('')
            setAdding(false)
            await onChanged()
        } catch (err) {
            setError(err.message)
        }
    }

    async function rename(e) {
        e.preventDefault()
        setError('')
        try {
            await updateGroup(renaming.id, {name: renaming.name})
            setRenaming(null)
            await onChanged()
        } catch (err) {
            setError(err.message)
        }
    }

    return (
        <div className={'flex-column gap-1'}>
            <div className={'access-table-wrap'}>
                <table className={'access-table'}>
                    <thead>
                        <tr>
                            <th scope={'col'} className={'access-feature-head'}>Feature</th>
                            {groups.map(group => (
                                <th key={group.id} scope={'col'}>
                                    {renaming?.id === group.id
                                        ? <form className={'access-rename'} onSubmit={rename}>
                                            <input value={renaming.name} autoFocus maxLength={40}
                                                   onChange={(e) => setRenaming({...renaming, name: e.target.value})}
                                                   onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null) }}/>
                                            <button type={'submit'} className={'button-small'}>Save</button>
                                          </form>
                                        : <div className={'access-group-head'}>
                                            <span className={'access-group-name'}>{group.name}</span>
                                            <span className={'stat-detail'}>
                                                {group.members.length} member{group.members.length === 1 ? '' : 's'}
                                            </span>
                                            {group.builtIn
                                                ? <span className={'stat-detail'}>Always everything</span>
                                                : <span className={'access-group-actions'}>
                                                    <button className={'btn-ghost button-small'}
                                                            onClick={() => setAll(group, group.permissions.length < features.length)}
                                                            disabled={saving !== null}>
                                                        {group.permissions.length < features.length ? 'All' : 'None'}
                                                    </button>
                                                    <button className={'btn-ghost button-small'}
                                                            onClick={() => setRenaming({id: group.id, name: group.name})}>Rename</button>
                                                    <button className={'btn-ghost button-small access-delete'}
                                                            onClick={() => onDeleteGroup(group)}>Delete</button>
                                                  </span>}
                                          </div>}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {features.map(feature => (
                            <tr key={feature.key}>
                                <th scope={'row'}>
                                    <span className={'access-feature-name'}>{feature.label}</span>
                                    <span className={'stat-detail'}>{feature.description}</span>
                                </th>
                                {groups.map(group => (
                                    <td key={group.id}>
                                        <Check checked={group.builtIn || group.permissions.includes(feature.key)}
                                               disabled={group.builtIn || saving !== null}
                                               label={`${feature.label} for ${group.name}`}
                                               onChange={(on) => toggle(group, feature.key, on)}/>
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {error && <p className={'auth-error'}>{error}</p>}

            {adding
                ? <form className={'flex gap-half fade-in'} onSubmit={addGroup}>
                    <input value={newName} autoFocus maxLength={40} placeholder={'Group name, e.g. Family'}
                           onChange={(e) => setNewName(e.target.value)}
                           onKeyDown={(e) => { if (e.key === 'Escape') setAdding(false) }}/>
                    <button type={'button'} onClick={() => setAdding(false)}>Cancel</button>
                    <button type={'submit'} className={'btn-primary'} disabled={!newName.trim()}>Add</button>
                  </form>
                : <div>
                    <button onClick={() => setAdding(true)}>New group</button>
                  </div>}
            <p className={'stat-detail'}>
                Changes apply straight away, including to people who are signed in.
                Only Admins can manage users and groups.
            </p>
        </div>
    )
}

// ---------- group servers ----------

// Which saved servers each group can use. "All servers" includes ones added later.
function ServerAccess({servers, groups, onChanged}) {
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')

    const hasAll = (group) => group.builtIn || !Array.isArray(group.servers)
    const has = (group, key) => hasAll(group) || group.servers.includes(key)

    async function save(group, next) {
        setSaving(true)
        setError('')
        try {
            await updateGroup(group.id, {servers: next})
            await onChanged()
        } catch (err) {
            setError(err.message)
        }
        setSaving(false)
    }

    // Turning "All servers" off keeps today's servers ticked, so nobody loses
    // access until you untick some; only servers added later are left out.
    function toggleAll(group, on) {
        save(group, on ? 'all' : servers.map(s => s.key))
    }

    function toggle(group, key, on) {
        const current = group.servers === 'all' ? [] : group.servers
        save(group, on ? [...current, key] : current.filter(k => k !== key))
    }

    return (
        <div className={'flex-column gap-1'}>
            <div className={'access-table-wrap'}>
                <table className={'access-table'}>
                    <thead>
                        <tr>
                            <th scope={'col'} className={'access-feature-head'}>Server</th>
                            {groups.map(group => (
                                <th key={group.id} scope={'col'}>
                                    <div className={'access-group-head'}>
                                        <span className={'access-group-name'}>{group.name}</span>
                                        <span className={'stat-detail'}>
                                            {hasAll(group) ? 'Every server'
                                                : `${servers.filter(s => group.servers.includes(s.key)).length} of ${servers.length}`}
                                        </span>
                                    </div>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <th scope={'row'}>
                                <span className={'access-feature-name'}>All servers</span>
                                <span className={'stat-detail'}>Every saved server, including ones added later.</span>
                            </th>
                            {groups.map(group => (
                                <td key={group.id}>
                                    <Check checked={hasAll(group)} disabled={group.builtIn || saving}
                                           label={`All servers for ${group.name}`}
                                           onChange={(on) => toggleAll(group, on)}/>
                                </td>
                            ))}
                        </tr>
                        {servers.map(server => (
                            <tr key={server.key}>
                                <th scope={'row'}>
                                    <span className={'access-feature-name'}>{server.name}</span>
                                    <span className={'stat-detail'}>{server.ipAddress}</span>
                                </th>
                                {groups.map(group => (
                                    <td key={group.id}>
                                        <Check checked={has(group, server.key)}
                                               disabled={hasAll(group) || saving}
                                               label={`${server.name} for ${group.name}`}
                                               onChange={(on) => toggle(group, server.key, on)}/>
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {!servers.length && <p className={'stat-detail'}>No servers saved yet. Add some on the Servers page.</p>}
            {error && <p className={'auth-error'}>{error}</p>}
            <p className={'stat-detail'}>
                People only see and use the servers their groups allow: browsing files, running scripts, SSH,
                ping and Wake-on-LAN. Groups without "All servers" can't add new servers or change a server's address.
            </p>
        </div>
    )
}

// The Server access view on the Servers page (admins only): loads the groups itself.
export function ServerAccessPanel({refreshUser}) {
    const [groupData, setGroupData] = useState(null)
    const [error, setError] = useState('')

    async function reload() {
        try {
            setGroupData(await listGroups())
            setError('')
        } catch (err) {
            setError(err.message)
        }
    }

    useEffect(() => {
        listGroups().then(setGroupData).catch(err => setError(err.message))
    }, [])

    if (error && !groupData) return <p className={'auth-error'}>Couldn't load groups: {error}</p>
    if (!groupData) return <span className={'skeleton'}/>

    // A backend from before server access doesn't send the server list.
    if (!Array.isArray(groupData.servers)) {
        return (
            <p className={'auth-error'}>
                The Carrier backend doesn't support server access yet. Deploy the latest backend, then come back here.
            </p>
        )
    }

    return (
        <div className={'flex-column gap-1 fade-in'}>
            <p className={'stat-detail'}>
                Pick which saved servers each group can use. People in more than one group can use every server
                their groups allow. Groups and their features are managed on the Groups page, members on the Users page.
            </p>
            <NewGroupTool onCreated={reload}/>
            <ServerAccess servers={groupData.servers || []} groups={groupData.groups}
                          onChanged={async () => { await reload(); await refreshUser?.() }}/>
        </div>
    )
}

// "New group" on the Server access view. The group starts with no servers
// and no features: tick its servers in the table, its features on the Groups
// page and its members on the Users page.
function NewGroupTool({onCreated}) {
    const [adding, setAdding] = useState(false)
    const [name, setName] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')

    function close() {
        setAdding(false)
        setName('')
        setError('')
    }

    async function create(e) {
        e.preventDefault()
        if (!name.trim() || busy) return
        setBusy(true)
        setError('')
        try {
            await createGroup({name: name.trim(), permissions: [], servers: []})
            await onCreated()
            close()
        } catch (err) {
            setError(err.message)
        }
        setBusy(false)
    }

    return (
        <div className={'flex-column gap-half'}>
            <div className={'server-toolbar'} role={'toolbar'} aria-label={'Group tools'}>
                {adding
                    ? <form className={'flex gap-half fade-in new-group-form'} onSubmit={create}>
                        <input value={name} autoFocus maxLength={40} placeholder={'Group name, e.g. Family'}
                               disabled={busy}
                               onChange={(e) => setName(e.target.value)}
                               onKeyDown={(e) => { if (e.key === 'Escape') close() }}/>
                        <button type={'button'} className={'button-small'} onClick={close} disabled={busy}>Cancel</button>
                        <button type={'submit'} className={'button-small btn-primary'} disabled={!name.trim() || busy}>
                            {busy ? 'Adding…' : 'Add group'}
                        </button>
                      </form>
                    : <button className={'button-small server-tool'} onClick={() => setAdding(true)}>
                        <svg width={'14'} height={'14'} viewBox={'0 0 24 24'} fill={'none'} stroke={'currentColor'}
                             strokeWidth={'2'} strokeLinecap={'round'} strokeLinejoin={'round'} aria-hidden={'true'}>
                            <path d={'M12 5v14M5 12h14'}/>
                        </svg>
                        New Group
                      </button>}
                <span className={'server-toolbar-summary'}>
                    {adding ? 'Starts with no servers; tick them below.' : 'Features are set on the Groups page, members on the Users page.'}
                </span>
            </div>
            {error && <p className={'auth-error'}>{error}</p>}
        </div>
    )
}

// ---------- pages ----------

// The accounts and groups, for the Users and Groups pages (admins only).
// Loads once when the page opens; `reload` re-reads both after a change.
function useAdminData() {
    const [users, setUsers] = useState(null)
    const [groupData, setGroupData] = useState(null)
    const [error, setError] = useState('')

    async function reload() {
        try {
            const [u, g] = await Promise.all([listUsers(), listGroups()])
            setUsers(u)
            setGroupData(g)
            setError('')
        } catch (err) {
            setError(err.message)
        }
    }

    useEffect(() => {
        Promise.all([listUsers(), listGroups()])
            .then(([u, g]) => {
                setUsers(u)
                setGroupData(g)
            })
            .catch(err => setError(err.message))
    }, [])

    return {users, groupData, error, reload}
}

// Shown while the data loads, or if it couldn't.
function AdminDataStatus({error, what}) {
    if (error) return <div className={'card'}><p className={'auth-error'}>Couldn't load {what}: {error}</p></div>
    return <div className={'card'}><span className={'skeleton'}/></div>
}

// The Users page: accounts, their passwords and the groups they're in.
export function UsersPage({user, refreshUser}) {
    const {users, groupData, error, reload} = useAdminData()
    const [addingUser, setAddingUser] = useState(false)
    const [deleting, setDeleting] = useState(null) // the account to confirm deleting
    const [revoking, setRevoking] = useState(null) // the account to confirm signing out everywhere

    async function afterUserChange({self} = {}) {
        await reload()
        if (self) await refreshUser()
    }

    if (!users || !groupData) return <div className={'page'}><AdminDataStatus error={error} what={'users'}/></div>

    const groups = groupData.groups

    return (
        <div className={'page'}>
            <div className={'card flex-column gap-1'}>
                <div className={'card-row'}>
                    <div>
                        <h2 className={'card-title'}>Users</h2>
                        <p className={'stat-detail'}>People who can sign in to Carrier, and the groups they're in.</p>
                    </div>
                    {!addingUser && <button className={'btn-primary'} onClick={() => setAddingUser(true)}>Add user</button>}
                </div>

                {addingUser &&
                    <NewUserForm groups={groups}
                                 onCancel={() => setAddingUser(false)}
                                 onCreated={async () => { setAddingUser(false); await reload() }}/>}

                <div className={'flex-column gap-half'}>
                    {users.map(account => (
                        <UserRow key={account.username} account={account} me={user} groups={groups}
                                 onChanged={afterUserChange}
                                 onDelete={setDeleting}
                                 onRevoke={setRevoking}/>
                    ))}
                </div>
            </div>

            {deleting &&
                <ConfirmModal title={`Delete ${deleting.username}?`} confirmLabel={'Delete'}
                              onCancel={() => setDeleting(null)}
                              onConfirm={async () => { await deleteUser(deleting.username); setDeleting(null); await reload() }}>
                    <p>They'll be signed out and won't be able to sign in again. This can't be undone.</p>
                </ConfirmModal>}

            {revoking &&
                <ConfirmModal title={`Sign ${revoking.username} out everywhere?`} confirmLabel={'Revoke sessions'}
                              onCancel={() => setRevoking(null)}
                              onConfirm={async () => { await revokeSessions(revoking.username); setRevoking(null) }}>
                    <p>Every browser and device signed in as {revoking.username} will need to sign in again. Their password stays the same.</p>
                </ConfirmModal>}
        </div>
    )
}

// The Groups page: the groups and which features each one can use.
export function GroupsPage({refreshUser}) {
    const {groupData, error, reload} = useAdminData()
    const [deleting, setDeleting] = useState(null) // the group to confirm deleting

    if (!groupData) return <div className={'page'}><AdminDataStatus error={error} what={'groups'}/></div>

    return (
        <div className={'page'}>
            <div className={'card flex-column gap-1'}>
                <div>
                    <h2 className={'card-title'}>Groups &amp; access</h2>
                    <p className={'stat-detail'}>Pick which features each group can use. People in more than one group get everything their groups allow.</p>
                </div>
                <GroupAccess features={groupData.features} groups={groupData.groups}
                             onChanged={async () => { await reload(); await refreshUser() }}
                             onDeleteGroup={setDeleting}/>
            </div>

            {deleting &&
                <ConfirmModal title={`Delete the ${deleting.name} group?`} confirmLabel={'Delete group'}
                              onCancel={() => setDeleting(null)}
                              onConfirm={async () => { await deleteGroup(deleting.id); setDeleting(null); await reload() }}>
                    <p>
                        {deleting.members.length
                            ? `${deleting.members.join(', ')} will be taken out of it and lose the features it gave them.`
                            : 'No one is in this group.'}
                    </p>
                </ConfirmModal>}
        </div>
    )
}
