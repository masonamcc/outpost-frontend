# Set up Wake-on-LAN

Wake-on-LAN lets Outpost turn a machine on by sending a "magic packet" to its network card. Three things must be in place: the BIOS setting, the operating system setting, and a wired connection.

## 1. Turn it on in the BIOS or UEFI

Reboot the machine into its firmware setup (usually `Del`, `F2` or `F10` at power-on) and look for a setting like:

- *Wake on LAN*, *Power On By PCI-E*, *Resume by LAN* or *Remote Wake Up*: set to **Enabled**.
- *ErP* or *Deep Sleep*: set to **Disabled**. These cut power to the network card when the machine is off.

The names vary by manufacturer. Save and exit.

## 2. Turn it on in the operating system

Outpost can do this for you over SSH:

1. [Set up SSH](doc:03-ssh) on the machine first.
2. Go to **Servers → Wake** and find the machine.
3. Press **Check** to read its setting, or **Turn on** to enable it. Both ask for the machine's SSH login.

Outpost sets it on the network card and makes it **persistent** across reboots, using NetworkManager when the machine has it, or a small `outpost-wol` systemd service otherwise. The user must be able to use `sudo`.

To do it by hand instead:

```sh
sudo ethtool -s <interface> wol g
```

## 3. Use a cable

Wake-on-LAN needs wired Ethernet. It rarely works over Wi-Fi.

## Waking a machine

In **Servers → Wake**, the **Wake** button sends the packet to the MAC address saved for the device. If the MAC is missing, save the device again from **Discover** while it is on.

The host needs `perl`, `ping` and `ip` to send packets and check which devices are online. They are installed on almost every Linux system.

## If it doesn't wake

- Shut the machine down normally. After a power cut, many machines won't wake until they've been powered on once.
- Check that the network card's lights stay on while the machine is off. If they don't, the BIOS is cutting its power (see ErP above).
- The packet only reaches the host's own network. Machines on another subnet or VLAN can't be woken directly.
