# Set up SSH on your servers

Scripts, Files, the SSH test and Wake-on-LAN setup all log in to your other machines over SSH, from the Outpost host. Each machine you want to manage needs an SSH server that accepts password logins.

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

Outpost logs in with a **username and password**, so password logins must be allowed. Check `/etc/ssh/sshd_config` for:

```
PasswordAuthentication yes
```

After changing it, restart SSH with `sudo systemctl restart ssh` (or `sshd`).

## On the Outpost host

The host needs `ssh` and `sshpass`:

```sh
sudo apt install openssh-client sshpass
```

## Add and test the server

1. Go to **Servers → servers** and add the machine by its IP, or save it from **Discover** on the Home page.
2. Open the machine, press **SSH**, enter its username and password and press **Connect**.
3. A message like `Connected to <hostname> as <user>` in the terminal means it works.

## How passwords are handled

- Passwords are used for a single request and never stored.
- The first time Outpost connects to a machine, it accepts and remembers that machine's host key.
- When something needs root, such as reading root-only folders, turn on **sudo**. The same password is sent to `sudo`, so the user must be allowed to use it.

## File browsing

The file explorer runs GNU `find` on the other machine. It is installed on standard Linux distributions; very small images (BusyBox, Alpine) may need the `findutils` package.
