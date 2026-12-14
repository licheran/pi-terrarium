# Pi Terrarium

A tiny animated world kept alive by the Raspberry Pi that serves it. The Pi's temperature moves a tree through the seasons, and its workload sets the wind.

**See it live: [pi-terrarium.duckdns.org](https://pi-terrarium.duckdns.org)**

![A pixel-art tree in autumn colours, bending in the wind under a glass dome](docs/screenshot.png)

## Status

The site is public, shows the Pi's real readings and deploys automatically.

- [x] **Site:** the terrarium, with simulated readings
- [x] **Pi setup:** secure the Pi and its place on the home network
- [x] **Manual deployment:** serve the site on the home network, with real readings
- [x] **CI/CD:** deploy automatically when a pull request is merged into `release`
- [x] **Public access:** a public address over HTTPS
- [x] **Operations:** uptime alerts, automatic updates and steps to rebuild the Pi

## How it works

```mermaid
flowchart LR
  dev[Development PC] -->|merge into release| ci[GitHub Actions<br/>test and build]
  ci -->|static files over a private network| web
  subgraph pi[Raspberry Pi 3B]
    script[Readings script] -->|every few seconds| json[(stats.json)]
    json --> web[nginx]
  end
  web -->|HTTPS| visitor[Visitor's browser<br/>draws the scene]
```

The browser does all the drawing. The Pi only serves static files, including a small one, `data/stats.json`, that the page reads every five seconds:

```json
{
  "updatedAt": "2026-01-31T12:00:00Z",
  "bootedAt": "2026-01-22T08:30:00Z",
  "cpuTempC": 48.3,
  "load": 0.12
}
```

`load` goes from 0 (idle) to 1 (all cores busy).

| CPU temperature | The tree |
|---|---|
| Below 38 °C | Icicles on bare branches |
| 38 to 44 °C | First leaves |
| 44 to 52 °C | Blossom |
| 52 to 60 °C | Fruit |
| 60 to 80 °C | Autumn, a new shade every 2 °C |
| 80 °C and above | Leaves all gone; the Pi is slowing itself down |

| CPU load | The wind |
|---|---|
| Below 10% | Still air |
| 10 to 40% | Breeze |
| 40 to 75% | Strong wind |
| 75% and above | Gale |

## Run it locally

You need Node.js 24.

```bash
npm install
npm run dev     # local site with simulated readings
npm test
npm run build   # type-check, then build to dist/
```

The tree artwork isn't in this repo (see [Credits](#credits)), so a fresh clone shows the scene without its tree. To add it, download the pack and save its sprite sheet as `src/assets/season-trees.png`.

If the scene doesn't move, your system is set to reduce motion: press **Play animation**.

Open **How this works** on the page to try your own readings; the circular arrow puts them back. You can also set them in the address: `?demo&temp=75&load=90&hour=22`.

To run it on a Raspberry Pi, see [pi/README.md](pi/README.md).

Every pull request into `main` or `release` runs the tests and the build in GitHub Actions. The version number on the live site is the number of the deployment that put it there.

## Key decisions

**A site about its own hosting.** The Pi's real readings drive the scene, so the hosting is part of the site. The trade-off is that the scene depends on the Pi: without readings it shows a resting state.

**Static files, no backend.** A [small script](pi/readings.py) on the Pi writes its readings to a file, and the page reads it. With no database, login or user input, there is less to attack and less for a 1 GB Pi to run. The trade-off is that visitors can't leave anything behind or interact with each other.

**nginx directly on the Pi, no Docker.** The Pi runs only a web server and one small script, so containers would use memory and need updating without solving a problem here. The trade-off is that a replacement Pi has to be set up by following [the steps](pi/README.md).

**GitHub deploys over a private network.** GitHub Actions builds the site, joins a Tailscale network (a private network between chosen devices) for a minute, and copies the files to the Pi. No port is opened on the router, and the key it uses can only write to the website folder. The trade-off is relying on one more outside service.

**DuckDNS and port forwarding for public access.** DuckDNS is a free service that keeps a name pointing at a home connection whose address can change. The router passes web traffic to the Pi and nothing else. This costs nothing and keeps the hosting entirely at home. The trade-off is that the name reveals the home connection's address, which a paid domain behind a service such as Cloudflare would hide.

**TypeScript and Vite, no framework.** The page is mostly one canvas drawing, so a UI framework would add weight without doing much. The trade-off is writing the small amount of page-updating code by hand.

## FAQ

**Are the readings real?**
Yes, when the page says "Live from the Pi". It labels simulated readings as simulated, and never substitutes them when real ones are missing. Visitors can try their own readings, which only changes what they see.

**Why build in GitHub Actions and not on the Pi?**
The Pi has 1 GB of memory, so it's better spent serving the site. It receives only the finished files.

**Does publishing the Pi's readings give anything away?**
Only temperature, load and uptime. Day and night follow the visitor's clock, so they don't hint at where the Pi is.

**Why not run GitHub's jobs on the Pi itself?**
It would avoid the private network, but GitHub advises against it for public repos, because a pull request could run code on the machine. Only collaborators can open pull requests here, but the Pi's safety shouldn't depend on that one setting. A runner would also use some of the Pi's 1 GB of memory all the time.

**Is it safe to open a home network to the internet?**
Only web traffic reaches the Pi; its login stays closed to the internet. The Pi can't connect to other devices at home, visitors can't send the site any data to store, and nginx limits how fast one visitor can make requests.

**What happens if the Pi breaks?**
A monitoring service outside the house sends an alert. Nothing on the Pi is unique, so it can be rebuilt from [the setup steps](pi/README.md) instead of a backup. The site is offline until that's done, because there's no second server.

**How do you undo a bad deployment?**
By reverting its pull request and deploying again. The Pi keeps only the current version, because Git already has the old ones.

## Credits

The tree is from [Season Trees](https://cherishspringer.itch.io/season-trees) by Cherish Springer. Its terms allow use in projects but not redistribution, so the artwork is left out of this repo.
