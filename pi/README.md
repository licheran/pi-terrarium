# Setting up the Pi

These files run the site on Raspberry Pi OS or Debian 13:

| File | What it does |
|---|---|
| `nginx.conf` | Tells nginx, the web server, which files to serve |
| `readings.py` | Writes the Pi's temperature, load and start time to a small file every 5 seconds |
| `readings.service` | Starts the script at boot and restarts it if it fails |

The steps assume you can log in over SSH and that the firewall (`ufw`) is on. Replace `<PI_LAN_IP>` with the Pi's address, `<LAN_RANGE>` with the home network's range (such as `192.0.2.0/24`), and `<USER>` with your user on the Pi.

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
sudo install -m 644 ~/terrarium-upload/pi/nginx.conf /etc/nginx/sites-available/pi-terrarium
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
