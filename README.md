# QA Tester

Give it a website, an app or a folder with source code. It tests everything that a computer can test and writes one
report: what is wrong, where, how bad it is and how to fix it, with a grade from A to F.

![The report](docs/report.png)

## Start

You need [Node.js](https://nodejs.org) 22 or newer. On GitHub, press the green button "Code", then "Download ZIP", and unpack the file.
Open a terminal in the unpacked folder and type:

```bash
npm start
```

The first time, this installs what is missing and downloads Chrome, Firefox and the engine of Safari, which takes a few
minutes. Then the start page opens in your browser. On Linux, the browsers may also need `sudo npx playwright install-deps`.

To see a report right away, press "Test the sample shop" on the start page. This is a small shop with planted mistakes that runs
on your computer. For the command line, `npm run demo` starts it at `http://localhost:4000`. `test/apps/bad.apk` is an app of
the same kind, and `test/apps/shop-bad.apk` is one for a phone.

It was developed and tested on Linux. Windows and Mac should work the same way, but nobody has tried it there yet.

## What it tests

| | Website | Android app | iPhone app |
|---|---|---|---|
| **Does it work?** | Pages and scripts, links, text, every control, forms, your own user journeys, API, error handling, random use | App file, rules of new Android versions, web links into the app. *On a phone:* install and start, every screen, unusual input, user journeys, random use, interruptions | App file |
| **Is it fast and strong?** | Speed, slow phone and connection, load, stress and spikes, memory, recovery from failures | App size. *On a phone:* speed, weak or no connection, memory | App size |
| **Can everyone use it?** | Accessibility (WCAG 2.2 A and AA), keyboard, zoom, languages and regions, personas | Accessibility, languages. *On a phone:* large text and dark theme, personas | Languages |
| **Does it look right?** | Phones and tablets, Firefox and the engine of Safari, changes since the last run | Screen sizes, changes since the last run | Screen sizes, changes since the last run |
| **Is it safe and private?** | Security settings, security scan, access between accounts, privacy | Security, secrets, privacy, outside libraries | Security, secrets, privacy, outside libraries |
| **Can it be found?** | Search engines, installable web app | Google Play rules | App Store rules |

For a folder with **source code** it looks for broken files, libraries with known security holes (npm, Yarn, pnpm),
secrets, and signs of neglect, and it can run the project's own tests (Node.js, Python, Java, Go, Rust, .NET, PHP, Ruby, Dart).

`node cli.js --list` shows every test with an explanation. What a computer cannot judge, such as whether people
understand the page, is in the report as a checklist.

## Proof for every problem

![A problem with its proof: the button in the picture has a ring around it, beside it are the steps, below it the answer of the server](docs/proof.png)

Open a problem in the report. It shows

- **the place**: a picture with a ring around it, the lines of code, or the answer of the server. Press the picture to see the
  whole screen. When the problem is in several places, the first three are shown,
- **how to see it**: the steps from opening the page or the app to the moment when it goes wrong, and what happens then,
- **technical details**: the element, the answer of the server, the error in the console, the crash log, or a command that
  repeats the request,
- **"Copy for the developer"**: all of this as text, for a ticket, an e-mail or a chat.

The PDF contains the same, and `problems.csv` and `junit.xml` have the steps too. In the texts, passwords and keys are replaced by
dots. The pictures show the pages as they were, so look at them before you send a report to somebody else.

## Only problems that are real

**Every problem is checked a second time.** When a test finds something, it goes back to the same place and looks again. What
does not come back is shown apart, as "Seen only once", and does not count. The test takes about a third longer because of
this. Under "How the test runs", or with `--once`, you can switch it off.

**What could not be tested is said at the top.** When the phone is not ready, a browser is missing or a check breaks off, the
report names these tests and the reason. They get no points, so a good grade never hides a gap. When Android itself crashes on
the phone, the app is not blamed for it.

**"This is fine."** Some findings are wanted. Open the problem in the dashboard and press "This is fine", with a reason if you
like. It leaves the list and no longer costs points, also in later tests. It comes back when it gets worse or turns up in
another place, unless you choose "Everywhere". What was marked is listed below the problems and can be counted again there.

**A new look** of a page is shown next to the old one, and the line between them can be moved. Press "The new look is right",
and later tests compare with the new pictures. Until then the change is reported again each time, so that it cannot be missed.

What you marked as fine is kept in `reports/fine.json`. Copy this file into your project to use it on another computer or in an
automatic build: `--fine fine.json`. `--new-look` approves all new pictures of a run.

**What is new, what is fixed.** A run is compared with the newest earlier one that had the same tests. So a quick test in
between does not hide what changed since the last full test. "Test again" on a report fills in everything as it was. Only
what you wrote for `fill Password with` and in `header` lines must be written again after the page was closed, because a report
never contains it. Addresses are shown in the report, so write a key in an address as `$NAME`, see "API tests" below.

## Without the dashboard

```bash
node cli.js https://example.com --quick
node cli.js https://example.com --login login.txt --journeys journeys.txt --personas older,blind
node cli.js https://example.com --authorized --journeys journeys.txt --api api.txt --pdf
node cli.js my-app.apk --phone
node cli.js ./my-project
node cli.js --help
```

The program ends with code 0 when all is well, 2 when there are critical problems (`--fail-on major` is stricter) and 1
when the test or a part of it could not run, for example because the phone was not ready. So it can stop a build. There, install
it with `npm ci` and `npx playwright install --with-deps`. Every report folder also has `junit.xml` for GitHub, GitLab and Jenkins,
`problems.csv` for Excel, and `report.json`.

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
`expect url /home`, `expect title Shop`. On a phone also `press back`. After a click, the next step first waits until everything has
arrived that the click called for, 5 seconds at most. For something slower, put `expect text Thank you` in between: that waits for the text.

**Personas** try the same journeys after a normal user has done them: a first-time visitor without an account, an impatient person
(slow connection, taps twice, goes back), an older person (large text, breaks), a blind person (keyboard and spoken names only), a
careless person (typing mistakes) and a person abroad (other time zone, accents in the name, translated page). The report shows who
reached the goal and where the others got stuck, with a film. A failure is tried a second time, and each habit is tried alone to find
the reason. These are fixed rules, not AI, so the result is the same every time. Your own persona is one line, such as
`Rosa: phone, large text, slow connection` (`--own-personas file`).

Every persona really does the steps, about ten times altogether. **Use a test copy of your product.** `$RANDOM` in a step becomes
a new number each time, for example for a new user name. Without journeys, the personas look for the main pages.

Not everything can be imitated: a break of 5 minutes moves the clock of the page, not that of the server. Personas do not replace
real people, who also tell you what they do not understand.

**A login** is written the same way, in a file of its own: `--login login.txt`. These steps run first, so that everything
behind the login is tested too. This works for websites and for apps on a phone.
For a website, write the logins of two customers and an admin under `login: Anna`, `login: Bert` and `login: Admin` in this file. Then the
tool also tries whether one customer can open the data of another, or the pages of the admin. It only reads. See `demo-site/login.txt`.

**API tests** are one line per request: `GET /api/products -> 200 has price`. A line `header Authorization: Bearer $TOKEN`
applies to all lines after it. `$TOKEN` is taken from an environment variable, also in an address or in data. An OpenAPI
description is found by itself or given with `--openapi`.

## On an Android phone

Install Google's free [Platform-Tools](https://developer.android.com/tools/releases/platform-tools), switch on "USB
debugging" on the phone, connect it and tap "Allow". The app is installed, used, and removed again, and the phone gets its
settings back. A small helper that reads the screen (6 KB, source in `src/apps/reader`) is copied to the phone and deleted at
the end. Use a phone without private data. An app that is already on the phone is only touched with `--replace`.
Buttons such as "Delete" or "Buy" are not pressed, except by "Random use", which taps anywhere. So log in with a test account.
Trying every screen takes up to 15 minutes. For a large app, allow more: `node cli.js my-app.apk --phone --minutes 60`. A complete
test with journeys and personas takes 15 to 45 minutes, and on a slow virtual phone an hour.

**No phone?** Google's free [Android Studio](https://developer.android.com/studio) contains virtual phones. Open its
Device Manager, create a phone and start it. QA Tester finds it by itself, and Platform-Tools are already included.

These tests were checked on the real Android 8, 11 and 16 in Google's emulator (the personas on 8 and 11), with the small shop app of this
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
| `src/proof.js`, `src/steps.js`, `src/web/pictures.js` | The proof of a problem: code lines, steps, pictures and the marked place |
| `src/again.js`, `src/fine.js` | The second look, and what somebody marked as fine |
| `src/settings.js` | What a report keeps of the settings, for "Test again". Passwords are left out |
| `src/scoring.js`, `src/finish.js` | Grade, comparison with the last run, saving |
| `public/view.js`, `public/style.css` | The report. The same files draw it in the dashboard, in the saved file and in the prototype |
| `public/icons.js`, `public/fonts` | Icons from [Lucide](https://lucide.dev) (ISC licence) and a shortened copy of the font [Mona Sans](https://github.com/github/mona-sans) (SIL Open Font License). They are included, so nothing is loaded from the internet |
| `test` | `npm test`. Every check has a planted mistake that it must find and a clean page on which it must stay silent |
| `data` | List of JavaScript libraries with known holes, from [Retire.js](https://github.com/RetireJS/retire.js) (Apache License 2.0). `npm run update-data` fetches the newest one |
| `prototype` | `qa-tester-prototype.html` shows the tool without installing it, with recorded results |

The look was checked with the design rules of [Hallmark](https://github.com/nutlope/hallmark) (MIT),
[Astryx](https://github.com/meta/astryx) (MIT) and [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0).
The pile on the start page is drawn in the manner of [Hairline](https://github.com/lucasmarkes/hairline) (MIT). No code of these
projects is included.

Settings: `PORT` for the dashboard, `QA_REPORTS` for the folder of the reports, `QA_PROXY` for a network proxy,
`CHROMIUM_PATH` for your own Chrome, `ADB_PATH` for your own adb.
