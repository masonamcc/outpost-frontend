# Troubleshooting

## The page doesn't load

Check that both containers are running on the host:

```sh
sudo docker ps --filter name=carrier
```

You should see `carrier-frontend` and `carrier-backend`. If not, start them again:

```sh
cd /opt/carrier && sudo docker compose up -d
```

Still nothing? Make sure TCP port `4455` is open in the host's firewall, and that you're using the host's current IP.

## Reading the logs

```sh
sudo docker logs carrier-backend
sudo docker logs carrier-frontend
```

Everything Carrier runs also shows up in the **Terminal** panel, on the right edge of the screen.

## Locked out of sign-in

Ten wrong passwords from one address within 15 minutes lock that address out. Wait 15 minutes and try again. Another admin can reset your password on the **Users** page.

## Stats show nothing

Server stats need `top`, `free`, `df` and `docker` on the host. Check that the account has the **Server stats** feature.

## Discover finds nothing

- The host must be on the same network as the devices.
- Devices that block ping may not show up. Installing `nmap` on the host helps.

## SSH fails

- `Permission denied`: wrong username or password, or password logins are turned off. See [Set up SSH](doc:03-ssh).
- `Connection refused`: no SSH server is running on that machine.
- `Host key verification failed`: the machine was reinstalled and has a new key. On the host, run `ssh-keygen -R <ip>` and try again.
- `sshpass: command not found`: install it on the host with `sudo apt install sshpass`.

## Wake-on-LAN doesn't work

See [If it doesn't wake](doc:04-wake-on-lan).

## Starting over

Your data lives in `/opt/carrier/data`. Removing it deletes every account, saved server and script, and gives you a new setup code:

```sh
cd /opt/carrier && sudo docker compose down
sudo rm -rf /opt/carrier/data
sudo docker compose up -d
sudo cat /opt/carrier/data/setup-code
```
