# QA Tester

Give it a website URL. It crawls the whole site in a real Chrome browser, tests every page on desktop, tablet and phone, and produces a scored HTML report (plus JSON).

## Run it

```bash
npm install
npx playwright install chromium      # one-time browser download

npm start                            # dashboard at http://localhost:3000
# or from the command line:
node cli.js https://your-site.com --pages 30 --devices desktop,tablet,mobile
```

Reports are saved in `reports/<run-id>/index.html`. The CLI exits with code 2 when it finds a critical issue, so you can use it in CI to fail a build.

Try it on the included buggy demo site: `npm run demo`, then test `http://localhost:4000`.

## What it tests on every page

| Category | Checks |
|---|---|
| Functional | HTTP 4xx/5xx, uncaught JS exceptions, console errors, failed resources, broken images |
| Links | Every internal and external link checked for 4xx/5xx/unreachable |
| Performance | Load time, TTFB, First Contentful Paint, page weight, request count |
| Accessibility | WCAG 2.1 A/AA via axe-core (contrast, labels, alt text, names, …) |
| SEO | title, meta description, h1, lang, canonical, image alt |
| Security | HTTPS, CSP/HSTS/X-Frame-Options/nosniff/Referrer-Policy, mixed content, insecure password forms |
| Mobile | Viewport tag, horizontal scroll, small tap targets, tiny text, per device |

Screenshots are captured for each device. Scores: critical=10, major=4, minor=1 points per page, giving a grade from A to F.

## Layout

- `src/runner.js`: crawler and test orchestration
- `src/checks/index.js`: all checks (add new ones here)
- `src/report.js`: HTML report
- `server.js` + `public/`: web dashboard (live progress over SSE, report history)
- `cli.js`: command line

Set `CHROMIUM_PATH` to use a specific Chrome binary.

## Roadmap (towards a pCloudy-style platform)

1. **Mobile apps (APK/IPA):** Appium + Android emulators (or real devices over ADB). Upload an APK, install it, explore the app automatically by tapping every element on each screen, and collect crashes (logcat), ANRs, screenshots, CPU/memory. Same report format.
2. **Login and user flows:** store credentials, record or describe user journeys ("add to cart → checkout") and replay them.
3. **AI explorer:** use an LLM to read each screen and decide what to tap or type, for deeper exploratory testing.
4. **Cross-browser:** Firefox and WebKit (Playwright supports both).
5. **Platform:** user accounts, job queue (BullMQ/Redis), scheduled runs, PDF export, email/Slack alerts, regression diff against the previous run.
