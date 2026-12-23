# QA Tester

Give it a website, an app or a folder with source code. It tests everything that a computer can test and writes one
report: what is wrong, where, how bad it is and how to fix it, with a grade from A to F.

![The report](docs/report.png)

## Start

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npx playwright install      # once: Chrome, Firefox and the engine of Safari
npm start                   # then open http://localhost:3000
```

To try it out, run `npm run demo` in a second window and test `http://localhost:4000`. This is a small shop with
planted mistakes. `test/apps/bad.apk` is an app of the same kind, and `test/apps/shop-bad.apk` is one for a phone.

It was developed and tested on Linux. Windows and Mac should work the same way, but nobody has tried it there yet.

## What it tests

| | Website | Android app | iPhone app |
|---|---|---|---|
| **Does it work?** | Pages and scripts, links, text, every control, forms, your own user journeys, API, error handling, random use | App file, rules of new Android versions, web links into the app. *On a phone:* install and start, every screen, unusual input, user journeys, random use, interruptions | App file |
| **Is it fast and strong?** | Speed, slow phone and connection, load, stress and spikes, memory, recovery from failures | App size. *On a phone:* speed, weak or no connection, memory | App size |
| **Can everyone use it?** | Accessibility (WCAG 2.2 A and AA), keyboard, zoom, languages and regions | Accessibility, languages. *On a phone:* large text and dark theme | Languages |
| **Does it look right?** | Phones and tablets, Firefox and the engine of Safari, changes since the last run | Screen sizes, changes since the last run | Screen sizes, changes since the last run |
| **Is it safe and private?** | Security settings, security scan, privacy | Security, secrets, privacy, outside libraries | Security, secrets, privacy, outside libraries |
| **Can it be found?** | Search engines, installable web app | Google Play rules | App Store rules |

For a folder with **source code** it looks for broken files, libraries with known security holes (npm, Yarn, pnpm),
secrets, and signs of neglect, and it can run the project's own tests (Node.js, Python, Java, Go, Rust, .NET, PHP, Ruby, Dart).

`node cli.js --list` shows every test with an explanation. What a computer cannot judge, such as whether people
understand the page, is in the report as a checklist.

## Without the dashboard

```bash
node cli.js https://example.com --quick
node cli.js https://example.com --authorized --journeys journeys.txt --api api.txt --pdf
node cli.js my-app.apk --phone
node cli.js ./my-project
node cli.js --help
```

The program ends with code 0 when all is well, 2 when there are critical problems (`--fail-on major` is stricter) and 1
when the test could not run, so it can stop a build. Every report folder also has `junit.xml` for GitHub, GitLab and
Jenkins, `problems.csv` for Excel, and `report.json`.

**User journeys** are plain English, one step per line. They really send their data, so use a test account.

```
test: Log in
open /account
fill User with mia
fill Password with $SHOP_PASSWORD
click Log in
expect text Hello mia
```

`$SHOP_PASSWORD` is taken from an environment variable, so that the password is not written down. Other steps: `choose Blue in Color`, `check Terms`, `uncheck Terms`, `press Enter`, `wait 2`, `expect no text Error`,
`expect url /home`, `expect title Shop`. On a phone also `press back`.

**A login** is written the same way, in a file of its own: `--login login.txt`. These steps run first, so that everything
behind the login is tested too. This works for websites and for apps on a phone.

**API tests** are one line per request: `GET /api/products -> 200 has price`. A line `header Authorization: Bearer $TOKEN`
applies to all lines after it. An OpenAPI description is found by itself or given with `--openapi`.

## On an Android phone

Install Google's free [Platform-Tools](https://developer.android.com/tools/releases/platform-tools), switch on "USB
debugging" on the phone, connect it and tap "Allow". The app is installed, used, and removed again, and the phone gets its
settings back. A small helper that reads the screen (6 KB, source in `src/apps/reader`) is copied to the phone and deleted at
the end. Use a phone without private data. An app that is already on the phone is only touched with `--replace`.
Buttons such as "Delete" or "Buy" are not pressed, except by "Random use", which taps anywhere. So log in with a test account.
Trying every screen takes up to 15 minutes. For a large app, allow more: `node cli.js my-app.apk --phone --minutes 60`.

**No phone?** Google's free [Android Studio](https://developer.android.com/studio) contains virtual phones. Open its
Device Manager, create a phone and start it. QA Tester finds it by itself, and Platform-Tools are already included.

These ten tests were checked on the real Android 8, 11 and 16 in Google's emulator, with the small shop app of this
project, once with planted mistakes and once without, and with free apps from F-Droid. They have not met a phone in the
hand yet, so phones from Samsung, Xiaomi and others may still bring surprises.

## What it does to a website

- Exploring only reads. Requests that could change something are blocked, and buttons such as "Delete" or "Buy" are not pressed.
- Load, stress and the security scan only run after you confirm that you may test the site (`--authorized`).
- Journeys, login steps and API tests are your own, so they do what you write.

## What leaves your computer

The tested website is opened as in a normal browser. For apps, the websites named in the app are asked whether they
confirm it. For source code, the names and versions of its npm libraries are sent to the public npm service, which knows
the security holes. The project's code, the app and the reports stay with you. The dashboard only answers to this computer.

## For developers

| Folder | Content |
|---|---|
| `src/methods.js` | The list of all tests. The dashboard, command line and report follow it |
| `src/web`, `src/apps`, `src/code` | The tests themselves |
| `src/scoring.js`, `src/finish.js` | Grade, comparison with the last run, saving |
| `public/view.js`, `public/style.css` | The report. The same files draw it in the dashboard, in the saved file and in the prototype |
| `test` | `npm test`. Every check has a planted mistake that it must find and a clean page on which it must stay silent |
| `data` | List of JavaScript libraries with known holes. `npm run update-data` fetches the newest one |
| `prototype` | `qa-tester-prototype.html` shows the tool without installing it, with recorded results |

Settings: `PORT` for the dashboard, `QA_REPORTS` for the folder of the reports, `QA_PROXY` for a network proxy,
`CHROMIUM_PATH` for your own Chrome, `ADB_PATH` for your own adb.
