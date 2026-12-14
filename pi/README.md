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
