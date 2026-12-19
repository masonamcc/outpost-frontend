# Getting started

Carrier runs on one Linux machine in your homelab: the **host**. From there it watches the host, finds devices on your network, wakes them, and runs scripts and browses files on them over SSH.

## What you need

- A Linux machine that stays on: a mini PC, an old desktop, a NAS or a Raspberry Pi.
- A wired network connection. Wi-Fi works, but Wake-on-LAN and network scans are more reliable over a cable.
- A user that can run `sudo` on that machine.
- Internet access during the install, to download Docker and the Carrier images.

## Install

On the host, run:

```sh
curl -fsSL https://api.rackie.io/install-carrier.sh | bash
```

The installer:

1. installs Docker if it's missing;
2. writes `/opt/carrier/docker-compose.yml`;
3. starts the `carrier-frontend` and `carrier-backend` containers;
4. prints a one-time **setup code**.

## Create the first account

1. Open `http://<host-ip>:4455` in a browser on the same network.
2. Enter the setup code, a username and a password.
3. That first account is an **admin**. Admins can create more accounts on the **Users** page.

The first time each account signs in, a short tour shows them around. Take it again any time from **Help** in the menu.

Lost the setup code? Until the first account exists, it is kept on the host:

```sh
sudo cat /opt/carrier/data/setup-code
```

## Updating

When a new version is out, an update button appears in the navbar. You can also re-run the install command. Accounts, saved servers and scripts are kept either way.

## Next steps

- [Prepare your network](doc:02-network) so devices keep the same address.
- [Set up SSH](doc:03-ssh) on the machines you want to manage.
- [Set up Wake-on-LAN](doc:04-wake-on-lan) to turn machines on from Carrier.
