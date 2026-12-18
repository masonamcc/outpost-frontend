# Set up SSH on your servers

Scripts, Files, the SSH test and Wake-on-LAN setup all log in to your other machines over SSH, from the Carrier host. Each machine you want to manage needs an SSH server that accepts password logins.

## On each server

Install and start the SSH server:

```sh
# Debian, Ubuntu, Raspberry Pi OS
sudo apt install openssh-server
sudo systemctl enable --now ssh

# Fedora, RHEL
sudo dnf install openssh-server
sudo systemctl enable --now sshd
```

Carrier logs in with a **username and password**, so password logins must be allowed. Check `/etc/ssh/sshd_config` for:

```
PasswordAuthentication yes
```

After changing it, restart SSH with `sudo systemctl restart ssh` (or `sshd`).

## On the Carrier host

The host needs `ssh` and `sshpass`:

```sh
sudo apt install openssh-client sshpass
```

## Add and test the server

1. Go to **Servers → servers** and add the machine by its IP, or save it from **Discover** on the Home page.
2. Press **SSH** on the machine's card.
3. Enter its username and password and press **Open session**.
4. The terminal opens with a live shell on that machine, in its own tab. Close the tab, or type `exit`, to end the session.

## How passwords are handled

- Passwords are used to log in and never stored. Carrier only logs in with a password (live sessions, scripts, files, the SSH test and Wake-on-LAN setup alike), never with the Carrier host's own SSH keys.
- The first time Carrier connects to a machine, it accepts and remembers that machine's host key.
- When something needs root, such as reading root-only folders, turn on **sudo**. The same password is sent to `sudo`, so the user must be allowed to use it.

## File browsing

The file explorer runs GNU `find` on the other machine. It is installed on standard Linux distributions; very small images (BusyBox, Alpine) may need the `findutils` package.
