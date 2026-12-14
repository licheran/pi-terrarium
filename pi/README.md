# Setting up the Pi

These files run the site on Raspberry Pi OS or Debian 13:

| File | What it does |
|---|---|
| `nginx/site.conf` | Tells nginx, the web server, which files to serve and how |
| `nginx/http.conf`, `nginx/https.conf` | Decide who gets the site over plain HTTP and over HTTPS |
| `readings.py` | Writes the Pi's temperature, load and start time to a small file every 5 seconds |
| `readings.service` | Starts the script at boot and restarts it if it fails |
| `duckdns.service`, `duckdns.timer` | Keep the public name pointing at the home connection |
| `updates.conf` | Extends automatic updates to the kernel and Tailscale, and restarts the Pi when they need it |

Nothing on the Pi is unique, so these steps are also how to replace it if its SD card fails. See [Replacing the Pi](#replacing-the-pi).

Replace `<PI_LAN_IP>` with the Pi's address, `<ROUTER_IP>` with the router's, `<LAN_RANGE>` with the home network's range (such as `192.0.2.0/24`), and `<USER>` with your user on the Pi.

## 0. Secure the Pi

Start with a fresh system without a desktop, and reserve a fixed address for the Pi on the router.

**Log in with a key instead of a password.** Create a key on the PC with `ssh-keygen -t ed25519`, add its public half to `~/.ssh/authorized_keys` on the Pi, and check that it works. Then, on the Pi, turn passwords off:

```bash
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' | sudo tee /etc/ssh/sshd_config.d/00-keys-only.conf
sudo sshd -t && sudo systemctl reload ssh
```

Keep that session open until you've logged in again from another window.

**Turn on the firewall.** Only the home network can log in. The Pi can reach the internet, but not other devices at home, so a break-in would stop at the Pi. The order matters, because the first matching rule wins:

```bash
sudo apt install ufw
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from <LAN_RANGE> to any port 22 proto tcp
sudo ufw allow out to <ROUTER_IP> port 53
sudo ufw allow out to <ROUTER_IP> port 67 proto udp
sudo ufw deny out to <LAN_RANGE>
sudo ufw enable
```

**Turn off IPv6**, which could give the Pi a public address that skips the router's port rules:

```bash
echo 'net.ipv6.conf.all.disable_ipv6 = 1' | sudo tee /etc/sysctl.d/90-no-ipv6.conf
sudo sysctl --system
```

**Install security updates automatically:**

```bash
sudo apt install unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades
```

## 1. Copy the files over

On the PC, in the project folder:

```bash
npm run build
ssh <USER>@<PI_LAN_IP> "rm -rf terrarium-upload && mkdir terrarium-upload"
scp -r dist pi <USER>@<PI_LAN_IP>:terrarium-upload/
```

Run the remaining steps on the Pi.

## 2. Start the readings

```bash
sudo install -D -m 644 ~/terrarium-upload/pi/readings.py /usr/local/lib/pi-terrarium/readings.py
sudo install -m 644 ~/terrarium-upload/pi/readings.service /etc/systemd/system/pi-terrarium-readings.service
sudo systemctl daemon-reload
sudo systemctl enable --now pi-terrarium-readings
```

After a few seconds, `cat /run/pi-terrarium/stats.json` shows the readings.

## 3. Put the site in place

```bash
sudo rm -rf /var/www/pi-terrarium
sudo mkdir -p /var/www
sudo cp -r ~/terrarium-upload/dist /var/www/pi-terrarium
sudo chmod -R a+rX /var/www/pi-terrarium
```

Admin rights are needed to change these files, so the web server can read the site but not alter it.

## 4. Start the web server

```bash
sudo apt update
sudo apt install nginx
sudo install -D -m 644 ~/terrarium-upload/pi/nginx/site.conf /etc/nginx/snippets/pi-terrarium.conf
sudo install -m 644 ~/terrarium-upload/pi/nginx/http.conf /etc/nginx/sites-available/pi-terrarium
sudo ln -sf /etc/nginx/sites-available/pi-terrarium /etc/nginx/sites-enabled/pi-terrarium
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

`nginx -t` checks the configuration. Only reload if it says the test is successful.

## 5. Open the firewall to the home network

```bash
sudo ufw allow from <LAN_RANGE> to any port 80 proto tcp
```

The site is now at `http://<PI_LAN_IP>` for devices on the home network, and nowhere else.

## 6. Let GitHub deploy the site

After this, merging into `release` replaces the site automatically. Changes to the files in this folder still need steps 1, 2 and 4, because GitHub gets no admin rights on the Pi.

GitHub reaches the Pi over [Tailscale](https://tailscale.com), a private network between chosen devices, so no port is opened on the router.

**On the Pi**, create a `deploy` user without a password or admin rights, and give it the website folder:

```bash
sudo apt install rsync
sudo adduser --disabled-password --gecos "" deploy
sudo chown -R deploy:deploy /var/www/pi-terrarium
```

**On the PC**, create a key for GitHub to log in with, and install it on the Pi. The text before the key limits it to copying files into the website folder; it can't run commands or read anything back.

```bash
ssh-keygen -t ed25519 -N "" -C deploy -f ~/.ssh/pi_deploy
echo "restrict,command=\"rrsync -wo /var/www/pi-terrarium\" $(cat ~/.ssh/pi_deploy.pub)" | ssh <USER>@<PI_LAN_IP> "cat > deploy_key.pub"
```

**On the Pi**:

```bash
sudo install -d -o deploy -g deploy -m 700 /home/deploy/.ssh
sudo install -o deploy -g deploy -m 600 ~/deploy_key.pub /home/deploy/.ssh/authorized_keys
```

**In Tailscale**, set the access rules so that GitHub can reach two ports on the Pi and nothing else can reach anything:

```json
{
  "tagOwners": {
    "tag:ci": ["autogroup:admin"],
    "tag:pi": ["autogroup:admin"]
  },
  "grants": [
    { "src": ["tag:ci"], "dst": ["tag:pi"], "ip": ["tcp:22", "tcp:80"] }
  ]
}
```

Then [install Tailscale](https://tailscale.com/docs/install/linux) on the Pi and connect it:

```bash
sudo tailscale up --advertise-tags=tag:pi --accept-dns=false
sudo ufw allow in on tailscale0 to any port 22,80 proto tcp
```

Under **Trust credentials**, add an **OpenID Connect** credential for GitHub with the writable `auth_keys` scope, the tag `tag:ci`, and this subject: `repo:<OWNER>@<OWNER_ID>/<REPO>@<REPO_ID>:environment:production`.

**In GitHub**, create an environment called `production` that only the `release` branch can use, with these secrets:

| Secret | Value |
|---|---|
| `ARTWORK` | The sprite sheet, from `base64 -w0 src/assets/season-trees.png` |
| `TAILSCALE_CLIENT_ID`, `TAILSCALE_AUDIENCE` | Shown after adding the credential in Tailscale |
| `PI_ADDRESS` | The Pi's Tailscale address, from `tailscale ip -4` |
| `PI_HOST_KEY` | `/etc/ssh/ssh_host_ed25519_key.pub` on the Pi, so GitHub can tell it's talking to the right machine |
| `DEPLOY_KEY` | The contents of `~/.ssh/pi_deploy`. Delete that file from the PC once it's saved. |

## 7. Make the site public

[DuckDNS](https://www.duckdns.org) is a free service that gives the home connection a name, even though its address can change. To use another name, replace `pi-terrarium` in `duckdns.service` and in both `nginx` files.

**Keep the name up to date.** The first line asks for the DuckDNS token without showing it, and saves it where only root can read it:

```bash
read -rsp "DuckDNS token: " TOKEN && printf 'TOKEN=%s\n' "$TOKEN" | sudo install -D -m 600 /dev/stdin /etc/pi-terrarium/duckdns; unset TOKEN
sudo install -m 644 ~/terrarium-upload/pi/duckdns.service /etc/systemd/system/pi-terrarium-duckdns.service
sudo install -m 644 ~/terrarium-upload/pi/duckdns.timer /etc/systemd/system/pi-terrarium-duckdns.timer
sudo systemctl daemon-reload
sudo systemctl start pi-terrarium-duckdns && echo updated
sudo systemctl enable --now pi-terrarium-duckdns.timer
```

**Let visitors in.** On the Pi, open the two web ports:

```bash
sudo ufw allow 80,443/tcp
```

On the router, forward TCP ports 80 and 443 to the same ports on the Pi. Don't forward port 22: SSH stays closed to the internet.

**Get the HTTPS certificate** from Let's Encrypt. Try a practice run first, because real attempts are limited:

```bash
sudo apt install certbot
sudo mkdir -p /var/www/certbot
sudo certbot certonly --webroot -w /var/www/certbot -d pi-terrarium.duckdns.org --register-unsafely-without-email --dry-run
```

If that succeeds, get the real one. It renews automatically, and nginx reloads each time:

```bash
sudo certbot certonly --webroot -w /var/www/certbot -d pi-terrarium.duckdns.org --register-unsafely-without-email --deploy-hook "systemctl reload nginx"
```

**Turn on HTTPS:**

```bash
sudo install -m 644 ~/terrarium-upload/pi/nginx/https.conf /etc/nginx/sites-available/pi-terrarium-https
sudo ln -sf /etc/nginx/sites-available/pi-terrarium-https /etc/nginx/sites-enabled/pi-terrarium-https
sudo nginx -t
sudo systemctl reload nginx
```

## 8. Keep it running

**Update everything automatically**, and restart at 4 am when an update needs it:

```bash
sudo install -m 644 ~/terrarium-upload/pi/updates.conf /etc/apt/apt.conf.d/60pi-terrarium
sudo unattended-upgrade --dry-run --debug 2>&1 | grep "Allowed origins"
```

The list should include `Raspberry Pi Foundation` and `Tailscale`. After a restart, the site comes back by itself.

**Get an alert when the site is down.** Have a monitoring service outside the home network, such as [UptimeRobot](https://uptimerobot.com), check `https://pi-terrarium.duckdns.org/data/stats.json` every few minutes. That address fails if the power, internet connection, name, certificate, web server or readings script does.

## Replacing the Pi

Follow steps 0 to 8 on the new one, with these differences:

- **Router:** reserve the old Pi's address for the new one, so that the port rules still apply.
- **Tailscale:** remove the old Pi from the list of machines. The access rules and GitHub's credential stay.
- **GitHub:** create a new deploy key, then update the `DEPLOY_KEY`, `PI_ADDRESS` and `PI_HOST_KEY` secrets.
- **DuckDNS:** use the same token.

Then open the Deploy workflow in GitHub Actions and choose **Run workflow** on the `release` branch, to put the current site back.
