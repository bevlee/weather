<img src="assets/icon.svg" width="64" height="64" alt="">

# Weather report

[Weather](https://weather.bevsoft.com) is a SvelteKit PWA that gives you a daily forecast, clothing suggestions and a spoken briefing.

- Select a day from the seven-day outlook to see its forecast.
- Compare feels-like temperatures, rain and UV for leaving home, lunch and heading home. Use **Edit times** to change these times.
- Use **iPhone setup** for an alarm briefing and Home Screen or Lock Screen widgets.
- Check the estimated window when clear-sky UV reaches 3 or higher.
- Get advice on layers, wind and whether to take an umbrella.
- Hear the briefing in a voice available on your device.
- Compare hourly temperature, UV and rain, with your commute times marked.

The forecast comes from [Open-Meteo](https://open-meteo.com/). The app remembers the chosen city and commute times in a cookie.

## Finding a city

Tap the city name to open the picker. It opens to **All cities** until you save a favourite, then opens to **Favourites**. Removing the last favourite returns you to **All cities**. Tap the star beside a city to save or remove it without changing the forecast.

Search for a city or country from either tab. Selecting a country opens its directory. Selecting a city changes the forecast. You can also star a city directly from the results. Search runs locally and matches names, alternate spellings in the directory and names typed without accents.

To browse, choose **All cities**, then select a country directly from the alphabetical list. For Australia, China, Japan and Indonesia, select a region next. Longer lists have alphabetical ranges. Tap a city name to change the forecast.

The star beside the city dropdown saves or removes the current city. Favourites appear most recently saved first and sync between tabs in this browser. The app stores city IDs and caches their labels locally.

**Use my location** requests a single position in an HTTPS browser after a tap. It requires permission. The browser compares that position with the bundled city list. It favours a featured centre within 8 km to avoid substituting an inner-city district. Otherwise it uses the closest listed place within 30 km. If the reported accuracy is worse than 25 km or no city is close enough, the previous forecast stays in place. These are approximate matching rules, not municipal boundaries. The app never watches for movement. Tap the button again after travelling.

The app sends the chosen city ID to the server. It does not submit the device position or favourites list. The server resolves the ID and sends the city's public coordinates to Open-Meteo. The cookie and any enabled push subscription use the same city and public coordinates. Forecast times follow the city. Notification delivery follows the device time zone.

### Updating the city list

The original Australian shortcuts retain their IDs and coordinates. Additional places are adapted from the [GeoNames gazetteer](https://download.geonames.org/export/dump/readme.txt), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We filter the source, round coordinates, select aliases and add labels for disambiguation. The directory includes capitals, regional capitals and cities of 100,000 or more, with additional places from the 15,000 dataset in New Zealand. Australia, mainland China, Japan and Indonesia also include populated places and administrative seats from GeoNames cities500. This includes towns and does not guarantee every locality. Where names repeat within a division, coordinates distinguish additional entries. Saved favourites with cached labels work independently of the full directory. Opening All cities starts a worker to group and sort the directory. The service worker may cache the asset earlier for offline use.

To refresh, download [cities500.zip](https://download.geonames.org/export/dump/cities500.zip), [cities15000.zip](https://download.geonames.org/export/dump/cities15000.zip) and [admin1CodesASCII.txt](https://download.geonames.org/export/dump/admin1CodesASCII.txt) to one directory and extract both ZIPs there. Run `node scripts/generate-cities.mjs /path/to/directory` followed by `pnpm test`. Include both generated files under `src/lib/data`. No lookup API or database import is required.

## Develop

Use Node.js 22 and pnpm 10.17.1. If you use nvm, run `nvm install` in the project directory to select the version in `.nvmrc`. Corepack can supply the pinned pnpm version.

```sh
git clone https://github.com/bevlee/weather.git
cd weather
corepack enable
pnpm install --frozen-lockfile
PUSH_SCHEDULER=off pnpm dev
```

Open the localhost URL printed by Vite. Forecasts, city selection and speech work without database credentials. Keep the scheduler off during ordinary development. Push notifications and a successful readiness check require the configuration below.

Run `pnpm check`, `pnpm test` and `pnpm build` before publishing changes. Run `git pull --ff-only` on an existing checkout to bring it up to date.

## Run in production

```sh
pnpm build
PORT=3000 ORIGIN=https://weather.example.com node build
```

Optional defaults, used before you save settings: `DEFAULT_LAT`, `DEFAULT_LON`, `DEFAULT_PLACE`, `DEFAULT_LEAVE` (`08:00`), `DEFAULT_HOME` (`17:30`). The fallback location is Sydney.

## API

- `GET /api/briefing`: JSON briefing for your saved settings
- `GET /api/briefing?format=text`: just the spoken text
- `GET /api/briefing?format=widget` returns the day plan, three daily times and UV forecast.
- Pass `lat`, `lon`, `place`, `leave`, `lunch` and `home` to override saved settings.

### iPhone voice and widgets

Choose a city and save your times first. Open **iPhone setup**. The link and script include the selected city's coordinates and times. Replace them after changing these settings. Both switch to tomorrow at your scheduled trip home in the forecast city's time zone.

- **Morning voice** — Copy the forecast link. Create a shortcut named My Weather with **Get Contents of URL** followed by **Speak Text** using the result. Run it once and allow access. Say “Siri, My Weather” or use **Automation → Alarm → Is Stopped**, select your alarm and run My Weather immediately. A Time of Day automation also works.
- **Widgets** — Paste the generated script into [Scriptable](https://apps.apple.com/app/scriptable/id1405459188) and run it once. Add the medium Home Screen or rectangular Lock Screen widget and select your script. iOS schedules updates. The script requests a refresh after 30 minutes and retries after 10 minutes on failure.

## Morning push notifications

Serve the production build over HTTPS. On iPhone, add it to the Home Screen,
open the installed app, then choose **Turn on notifications**. Choose a city at
the top of the page and set your notification time under **Daily forecast alert**.
**Send test** checks delivery.
The notification includes a short forecast and sunscreen window. Tapping opens the
briefing and attempts to read it with the phone's voice; press **Listen to my day**
if the browser requires another tap. Notifications cannot reliably start speech
while the phone is locked.

Subscriptions are stored in PostgreSQL. The scheduler checks every minute using
its saved device timezone and catches up up to 90 minutes late. Transaction and
scheduler advisory locks coordinate overlapping pods during deployments.
Forecasts are fetched on demand and are not stored in the database.

Required environment:

- `DATABASE_URL`: dedicated application database connection URL
- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`: stable signing key pair; preserve these across deployments
- `VAPID_SUBJECT`: optional contact URI, such as `mailto:you@example.com`
- `DEFAULT_NOTIFY_AT`: default notification time, `07:00`
- `PUSH_SCHEDULER=off`: disable scheduled sends

For local notification testing, provide a PostgreSQL database and a VAPID key pair.
The database integration test runs only with `TEST_DATABASE_URL` and the same
`DATABASE_URL`, both pointing to a disposable test database.

Sun protection advice and the UV chart use Open-Meteo's clear-sky UV forecast.

## Deploying a change

Push to `main` from any machine to update [weather.bevsoft.com](https://weather.bevsoft.com). Follow the [Deploy weather workflow](https://github.com/bevlee/weather/actions/workflows/deploy.yml) for progress. You can also rerun it manually on `main`.

1. GitHub Actions type-checks the project, tests the deployment and rollback against a temporary Git repository, and runs the app tests with an isolated PostgreSQL database.
2. A successful run builds the Linux ARM64 image and publishes it to `ghcr.io/bevlee/weather` using GitHub's temporary workflow token.
3. The workflow verifies anonymous registry access and checks that the commit is still the tip of `main`. It pins the image digest in a copy of `deploy/deployment.yaml` on the [production branch](https://github.com/bevlee/weather/tree/production).
4. Flux checks that branch every minute. Kubernetes keeps the existing pod available while the replacement starts. Actions waits up to about six minutes for the homepage, `/readyz` and `/_app/version.json` to report the expected commit in two consecutive checks.

### Automatic rollback

Failed tests and builds leave production unchanged. If a promoted release fails its live checks, Actions commits the previous Deployment manifest, including its exact image digest, back to `production`. Flux applies the rollback. Actions checks the previous build again and reports whether it recovered. The failed deployment stays red in Actions so the problem is visible.

Rollback only runs during the deployment check. It leaves `main`, the database and signing keys untouched. It skips unchanged deployments and refuses to overwrite a newer production commit. Fix or revert the change on `main` before the next release. Flux can overwrite manual changes to the live Deployment, including Skaffold deployments.

Run `bash scripts/test-deploy-release.sh` to exercise the release logic locally with simulated HTTP responses and an isolated Git remote.

### Cluster setup and troubleshooting

The app uses the `weather-report` namespace. Provision the `weather-report-db` Secret with key `url` and the `weather-report-vapid` Secret with keys `publicKey` and `privateKey`. Keep credentials out of Git. Reuse the existing keys and database on updates so subscriptions keep working.

The configured cluster already has Flux and the weather resources. In a replacement cluster, install Flux, apply `deploy/kubernetes.yaml`, configure the Secrets, apply the Deployment from the production branch, then apply `deploy/flux.yaml`. The reconciler can patch only the existing weather Deployment. It can list deployments, replica sets and pods in that namespace to check rollout health. Infrastructure and Flux permission changes require a separate administrative review and apply.

To check a rollout from a machine with cluster access, run the following commands.

```sh
kubectl config current-context
kubectl -n weather-report get gitrepositories.source.toolkit.fluxcd.io,kustomizations.kustomize.toolkit.fluxcd.io
kubectl -n weather-report rollout status deployment/weather-report
bash scripts/verify-release.sh "$(git rev-parse HEAD)"
```

Rolling updates keep the previous pod available until the replacement is ready.
`/readyz` checks the database and signing-key configuration, independently of the
external weather API. Database locks coordinate concurrent subscription updates
and scheduled sends. The app needs no persistent volume. Back up PostgreSQL
and the VAPID Secret separately for recovery.
