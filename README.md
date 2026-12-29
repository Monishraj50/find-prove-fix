# QA Tester

Give it a website, an app or a folder with source code. It tests everything that a computer can test and writes one
report: what is wrong, where, how bad it is and how to fix it, with a grade from A to F.
It runs on your computer, and [GitHub can run it by itself](#in-a-pipeline-on-github), with every change and every night.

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

It runs on Linux, Windows and Mac. All three are tried on GitHub: the program's own tests, and the first start as on a new computer.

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
the phone, the app is not blamed for it. When a page hangs, its script is stopped after 20 seconds. The report names the page or
the click that did it, and everything else is tested.

**"This is fine."** Some findings are wanted. Open the problem in the dashboard and press "This is fine", with a reason if you
like. It leaves the list and no longer costs points, also in later tests. It comes back when it gets worse or turns up in
another place, unless you choose "Everywhere". What was marked is listed below the problems and can be counted again there.

**A new look** of a page is shown next to the old one, and the line between them can be moved. Press "The new look is right",
and later tests compare with the new pictures. Until then the change is reported again each time, so that it cannot be missed.

What you marked as fine is kept in `reports/fine.json`. Copy this file into your project to use it on another computer or in an
automatic build: `--fine fine.json`. `--new-look` approves all new pictures of a run.

**What is new, what is fixed.** A run is compared with the newest earlier one that had the same tests. So a quick test in
between does not hide what changed since the last full test. "Fixed" is only said when the new run could have met the problem
again. So nothing is called fixed on a page that only shows an error now, on a screen that was not chosen this time, or by a
run without your login or without the API test or journey that failed.

**"Test again"** on a report fills in everything as it was. Only passwords must be written again after the page was closed,
because a report never contains them: what you wrote for `fill Password with`, in `header` lines, as a password in the data of an API test,
and for a protected server. The rest of an address is shown in the report, also a key such as `?token=`. In an API test you can write
`$NAME` in its place, see "API tests" below.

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
when the test or a part of it could not run, for example because the phone was not ready. So it can stop a build. With `--only-new`, only
problems do that which the last test did not have, and `--name shop` joins the tests of all copies of a product, wherever they stand. For GitHub there is a
[ready-made action](#in-a-pipeline-on-github). Elsewhere, install the program with `npm ci` and `npx playwright install --with-deps`.

Every report folder also has `junit.xml` for GitLab and Jenkins, `problems.csv` for Excel, and `report.json`. `--one-file` makes one more: the whole
report with its pictures and films in a single file, to send it to somebody.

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

**A protected test server** asks for a name and a password in a small window of the browser, before any page opens. Write both into the
address: `https://name:password@test.my-shop.com`. Only this server gets them, and the password does not appear in the report. In a
password, write `/` as `%2F`, `?` as `%3F` and `#` as `%23`. Or take it from an environment variable:
`node cli.js 'https://name:$SERVER_PASSWORD@test.my-shop.com'`, in the Windows command prompt without the quotes.
This also works in an `open` step, in an API test and for `--openapi`.

**API tests** are one line per request: `GET /api/products -> 200 has price`. A line `header Authorization: Bearer $TOKEN`
applies to all lines after it. `$TOKEN` is taken from an environment variable, also in an address or in data. An OpenAPI
description is found by itself or given with `--openapi`.

## In a pipeline on GitHub

GitHub can run these tests by itself, so that nobody has to think of them:

| When | What happens |
|---|---|
| **With every change** | The quick test runs on a copy of your product. The pull request gets one message: the grade, what is new, what is fixed, and a link to the report with the proof. A new critical problem stops the change |
| **Every night** | The full test runs. When something is new, a message about it is opened as an issue, and GitHub sends it to everybody who watches the repository. It closes by itself when everything is repaired |
| **Before a release** | Start the full test by hand: on GitHub press "Actions", "QA Tester", "Run workflow". Or [put it in front of your release](#stop-a-release), and a new critical problem stops it |

**Old problems stop nothing.** What the main branch already has is only counted. So you can start with a product that is far from perfect.

**A red result does not lock the merge button by itself.** GitHub does that with a rule: in the repository press "Settings", "Rulesets", "New branch ruleset". Make it "Active",
add the default branch as a target, tick "Require status checks before merging", and add the name of the job, here `Website`. GitHub allows this for public repositories, and for
private ones with a paid plan. [GitHub explains it here](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository).

**Set it up.** Press "Automatic" on the start page of QA Tester, say what is in your repository, and open the finished file on GitHub.

![The page "Automatic": on the left what is in the repository, on the right the finished file](docs/automatic.png)

Or write `.github/workflows/qa-tester.yml` yourself:

```yaml
# Tests this product with QA Tester: every change, every night, and whenever somebody starts it by hand.
name: QA Tester
on:
  pull_request:
  push:
    branches: [main]
  schedule:
    - cron: '34 3 * * *'
  workflow_dispatch:
    inputs:
      accept:
        description: Everything is fine as it is. Take this result as the new standard
        type: boolean
permissions:
  contents: read
  pull-requests: write
  issues: write
concurrency:
  group: qa-tester-${{ github.event_name }}-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
jobs:
  website:
    name: Website
    if: github.event_name != 'schedule'
    runs-on: ubuntu-latest
    timeout-minutes: 60
    steps:
      - uses: actions/checkout@v7
      - run: npm ci
      - uses: Monishraj50/find-prove-fix@main
        with:
          start: npm start
          target: http://localhost:3000
          login: |
            open /login
            fill Email with me@example.com
            fill Password with $SHOP_PASSWORD
            click Log in
        env:
          SHOP_PASSWORD: ${{ secrets.SHOP_PASSWORD }}
  live:
    name: Live website
    if: github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'
    runs-on: ubuntu-latest
    timeout-minutes: 60
    steps:
      - uses: Monishraj50/find-prove-fix@main
        with:
          target: https://www.my-shop.com
          name: Live website
```

`start` starts your product, and it is tested as soon as its address answers. Passwords do not stand in the file: save them on GitHub under
Settings, Secrets and variables, Actions, and name them under `env`. Without a live website, leave out the job `live`, and the line with `if` in the other one.
Then the copy is also tested at night.

**An app** is one step after its build. GitHub starts a virtual phone for it:

```yaml
      - uses: Monishraj50/find-prove-fix@main
        with:
          target: app/build/outputs/apk/debug/*.apk
          phone: yes
```

**Source code** needs only `target: .`

### Stop a release

Put the test in front of the job that publishes your product. With `needs`, that job only starts when the test let it pass:

```yaml
on:
  push:
    tags: ['v*']
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: npm ci
      - uses: Monishraj50/find-prove-fix@main
        with:
          start: npm start
          target: http://localhost:3000
          test: full
  publish:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - run: echo "Here come your own steps that publish the product"
```

Is there a test copy on a server? Then leave out `start` and write its address, such as `target: https://test.my-shop.com`. Does the server ask for
a name and a password itself? Then write `target: https://name:$SERVER_PASSWORD@test.my-shop.com`, and save `SERVER_PASSWORD` like the other passwords.

### Settings and limits

**When something stops a change that should pass**, there are three ways. Repair it. Or press "This is fine" in the dashboard on your computer, copy `reports/fine.json`
into the repository and add `fine: fine.json`. Or let everything pass as it is: "Run workflow" on the main branch, with a tick at "Everything is fine as it is".

| Setting | What it does |
|---|---|
| `target` | What is tested: an address, the file of an app, or `.` for the source code |
| `start`, `wait` | The command that starts the product, and how many seconds it may take until it answers (120) |
| `name` | The name of the product. Needed when a repository has several websites or apps |
| `test` | `quick` or `full`. Without it, a change gets the quick test, a night and a start by hand the full one |
| `stop-at`, `stop-for` | From which level on a problem stops the run: `critical`, `major`, `minor` or `never`. And whether `new` problems do that, or `all` |
| `login`, `journeys`, `api`, `personas` | As described above, as text or as a file of the repository |
| `allowed` | `yes` adds load, stress and the security scan. For source code, it also runs the project's own tests |
| `phone` | `yes` for a virtual phone with Android 14, or another version from 11 to 16 |
| `fine` | The file with what was marked as fine |
| `share-report`, `keep-days` | `yes` shows everything in a public repository too. And how many days GitHub keeps the report (14) |
| `more` | More settings of the command line, such as `--pages 50` |
| `token` | Only for special cases. Without it, the key that every run gets from GitHub is used |

**Who can see it?** In a private repository, everybody who can open the repository. In a public one, everybody. So QA Tester shows only the numbers there, and writes no
message about a problem, unless you set `share-report: yes`. To compare, it keeps a short version of the last reports and some pictures of the pages in GitHub's cache, and
in a public repository somebody who tries hard can read them. So for a product that is not public yet, use a private repository.

**What it costs.** Public repositories pay nothing. Private ones have some free minutes each month, and GitHub shows what is left in your settings under "Billing".
This is how long the samples in this repository take there: 5 minutes for the full test of a small shop, with journeys and personas, 17 minutes for the quick test of
a small app on a virtual phone, and 10 seconds for source code. A large product needs longer.

**Good to know.** A change from a copy of the repository (a fork) gets no passwords from GitHub. So what needs one is left out there, such as the login, and the message says so.
A protected server cannot be tested for such a change.
When nothing was tested for a week, GitHub forgets the last test, and the next one is the new standard. In a public repository without any activity for 60 days, GitHub stops the nights.
iPhone apps are tested as a file only.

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
| `src/settings.js` | What a report keeps of the settings, for "Test again", without passwords. And the logins of protected servers |
| `src/scoring.js`, `src/finish.js` | Grade, comparison with the last run, saving |
| `src/compare.js`, `src/asked.js`, `src/verdict.js` | What is new, what is fixed, and whether a new problem stops a release |
| `action.yml`, `github` | The action for GitHub: `plan.js`, `run.js`, `memory.js`, `tell.js` and `end.js` are its steps, in this order. `words.js` writes the message |
| `public/pipeline.js` | Writes the workflow file for the page "Automatic" |
| `.github/workflows` | `own-tests.yml` runs the tests of `npm test` in three parts side by side, and the first start as on a new computer. `sample.yml` tries the action on the sample shop, on this project and on the sample app. Every change is tried on Linux and Windows. The Mac takes part when somebody starts them by hand |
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
