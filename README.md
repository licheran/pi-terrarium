# Pi Terrarium

A tiny animated world kept alive by the Raspberry Pi that serves it. The Pi's temperature moves a tree through the seasons, and its workload sets the wind.

![A pixel-art tree in autumn colours, bending in the wind under a glass dome](docs/screenshot.png)

## Status

The site works locally with simulated readings. It isn't running on the Pi or online yet.

- [x] **Site:** the terrarium, with simulated readings
- [ ] **Pi setup:** secure the Pi and its place on the home network
- [ ] **Manual deployment:** serve the site on the home network, with real readings
- [ ] **CI/CD:** deploy automatically when a pull request is merged into `release`
- [ ] **Public access:** a public address over HTTPS
- [ ] **Operations:** uptime alerts, updates and recovery

## How it works

This is the intended design. Dashed parts aren't built yet.

```mermaid
flowchart LR
  dev[Development PC] -.->|merge into release| ci[GitHub Actions<br/>test and build]
  ci -.->|deploy static files| web
  subgraph pi[Raspberry Pi 3B]
    script[Readings script] -.->|every few seconds| json[(stats.json)]
    json -.-> web[Web server]
  end
  web -.-> visitor[Visitor's browser<br/>draws the scene]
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

Every pull request into `main` or `release` runs the tests and the build in GitHub Actions.

## Key decisions

**A site about its own hosting.** The Pi's real readings drive the scene, so the hosting is part of the site. The trade-off is that the scene depends on the Pi: without readings it shows a resting state.

**Static files, no backend.** A script on the Pi will write its readings to a file, and the page will read it. With no database, login or user input, there is less to attack and less for a 1 GB Pi to run. The trade-off is that visitors can't leave anything behind or interact with each other.

**TypeScript and Vite, no framework.** The page is mostly one canvas drawing, so a UI framework would add weight without doing much. The trade-off is writing the small amount of page-updating code by hand.

How the site gets deployed and how it becomes public are still open, and will be added here once settled.

## FAQ

**Are the readings real?**
Not yet. The page labels simulated readings as simulated, and never substitutes them when real ones are missing. Visitors can try their own readings, which only changes what they see.

**Why build in GitHub Actions and not on the Pi?**
The Pi has 1 GB of memory, so it's better spent serving the site. It will receive only the finished files.

**Does publishing the Pi's readings give anything away?**
Only temperature, load and uptime. Day and night follow the visitor's clock, so they don't hint at where the Pi is.

## Credits

The tree is from [Season Trees](https://cherishspringer.itch.io/season-trees) by Cherish Springer. Its terms allow use in projects but not redistribution, so the artwork is left out of this repo.
