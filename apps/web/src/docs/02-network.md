# Prepare your network

Carrier saves devices by their IP address. If a device gets a new address from your router, Carrier loses track of it. Give every server a fixed address first.

## Give servers a fixed address

Pick **one** of these for each machine:

- **DHCP reservation (recommended).** In your router's admin page, look for *DHCP reservation*, *static lease* or *address reservation*. Tie the machine's MAC address to an IP. Nothing changes on the machine itself.
- **Static IP on the machine.** Set the address in the machine's network settings. Choose one outside your router's DHCP range, so nothing else is handed the same address.

Do the same for the Carrier host, so its page is always at the same `http://<host-ip>:4455`.

## Find your devices

On the Home page, open **Discover**. Carrier scans the host's local network and lists every device that answers, with its IP, name and MAC address. Press **Add** to save one (this needs the **Manage servers** feature).

- Installing `nmap` on the host makes scans faster and adds vendor names:

  ```sh
  sudo apt install nmap
  ```

- Phones and laptops often use a *private* (randomized) MAC address. Carrier marks these. They can't be woken, and the address may change.

## Firewall

The installer opens port `4455` if `ufw` is active. With another firewall, allow TCP port `4455` on the host yourself. The backend is never exposed: only the frontend port is published.

The Carrier host's own firewall doesn't affect the devices it manages. Each server still has to accept SSH (port `22`) from the host.

## Reaching Carrier from outside your home

Carrier is meant for your local network. Don't forward port `4455` on your router. To use it while away, connect to your home network through a VPN such as WireGuard or Tailscale.
