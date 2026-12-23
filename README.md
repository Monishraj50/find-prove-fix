# QA Tester

Give it a website URL or an Android APK and get one scored HTML report (plus JSON). See [PLAN.md](PLAN.md) for coverage and next phases.

## Run it

```bash
npm install
npx playwright install chromium      # one-time browser download

npm start                            # dashboard at http://localhost:3000
# or from the command line:
node cli.js https://your-site.com --pages 30 --devices desktop,tablet,mobile
node cli.js my-app.apk
node cli.js https://your-site.com --flows journeys.txt --browsers firefox,webkit --authorized
```

Reports are saved in `reports/<run-id>/index.html`. The CLI exits with code 2 when it finds a critical issue, so you can use it in CI to fail a build.

`--authorized` adds the load test and security scan. Use it only on sites you own or may test.
Firefox and Safari's engine need `npx playwright install firefox webkit` first.
Journeys really submit forms. See `demo-site/journeys.txt` for the format.
The dashboard only listens on this computer, because it has no user accounts yet. Set `QA_PROXY` if you browse through a proxy.

Try `demo-site/buggy.apk`, or try it on the included buggy demo site: `npm run demo`, then test `http://localhost:4000`.

## Checks on every web page

| Category | Checks |
|---|---|
| Functional | HTTP 4xx/5xx, uncaught JS exceptions, console errors, failed resources, broken images |
| Links | Every internal and external link checked for 4xx/5xx/unreachable |
| Performance | Load time, TTFB, First Contentful Paint, page weight, request count |
| Accessibility | WCAG 2.1 A/AA via axe-core (contrast, labels, alt text, names, …) |
| SEO | title, meta description, h1, lang, canonical, image alt |
| Security | HTTPS, CSP/HSTS/X-Frame-Options/nosniff/Referrer-Policy, mixed content, insecure password forms |
| Mobile | Viewport tag, horizontal scroll, small tap targets, tiny text, per device |

Screenshots are captured for each device. Scores: critical=10, major=4, minor=1 points per distinct problem per page, giving a grade from A to F.

## Layout

- `src/runner.js`: crawler and test orchestration
- `src/checks/index.js`: all checks (add new ones here)
- `src/explorer.js`: clicks through controls without changing data
- `src/suites.js`: API, journeys, load, slow connection, security scan, regression
- `src/apk.js`, `src/axml.js`: Android app checks
- `src/scoring.js`: grades
- `src/report.js`: HTML report
- `server.js` + `public/`: web dashboard (live progress over SSE, report history)
- `cli.js`: command line

Set `CHROMIUM_PATH` to use a specific Chrome binary.

