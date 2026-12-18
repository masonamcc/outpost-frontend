# Users and access

The first account is an admin. Admins manage everyone else on the **Users** and **Groups** pages.

## Add people

1. On **Users**, add a user and set their password.
2. Put them into one or more groups.
3. They sign in at the same `http://<host-ip>:4455`.

## Groups and features

Each group has a list of features its members can use, set in the feature × group grid on **Groups**. A user in several groups gets everything those groups allow.

| Feature | Allows |
| --- | --- |
| Server stats | Host stats on Home |
| Discover devices | Network scan, saving devices |
| Wake devices | Wake-on-LAN packets, online status |
| Set up Wake-on-LAN | Checking or turning on Wake-on-LAN over SSH |
| Manage servers | Adding, pinging and removing saved servers |
| SSH to servers | Opening live SSH sessions |
| Run scripts | Running saved scripts |
| Write scripts | Writing, saving and deleting scripts |
| Browse files | Browsing and downloading files on saved servers |
| Mount NAS | The Mount NAS tool |
| Install updates | Installing new versions |

## Good to know

- The built-in **Admins** group always has every feature. Only admins manage accounts or run raw commands.
- Changes apply immediately.
- Resetting a password signs that user out everywhere.
- Carrier won't let you remove the last admin.
