# Plan

QA Tester gets a website, an app or a folder with source code and gives back one report. This page says which kinds of
testing it covers, what is missing, and what is worth building next. The research behind it is in
`research/reports/App and website testing platform features.md`.

## Every kind of testing, and where it stands

**Done** means that the test exists, finds a planted mistake and stays silent on a clean example.
**Pretend phone** means the same, but only with a program that answers like an Android phone. It still has to run on a real one.

| Kind of testing | Websites | Android apps | iPhone apps |
|---|---|---|---|
| Functional and smoke | Done | Pretend phone | Needs a Mac |
| Clicking through every screen | Done, reads only | Pretend phone | Needs a Mac |
| User journeys, start to end | Done, with video | Pretend phone | Needs a Mac |
| Forms and wrong input | Done | Pretend phone | Needs a Mac |
| Random use (monkey) | Done | Pretend phone | Needs a Mac |
| API | Done: calls of the page, own list, OpenAPI | Test the API's address as a website | The same |
| Error handling and recovery | Done | Pretend phone: no connection, interruptions | Needs a Mac |
| Speed | Done | Pretend phone; size without a phone | Size only |
| Slow phone and slow connection | Done | Pretend emulator; on a real phone by hand | Needs a Mac |
| Load, stress and spikes | Done | Test the app's server as a website | The same |
| Memory and long use | Done | Pretend phone | Needs a Mac |
| Accessibility | Done | Done for the app file; pretend phone for large text | Needs a Mac |
| Keyboard and zoom | Done | Does not apply | Does not apply |
| Languages and regions | Done | Done | Done |
| Phones, tablets, browsers | Done: 5 screens, 3 browser engines, all simulated | Done for the app file | Done for the app file |
| Changes since the last run, also in pictures | Done | Done; pictures: pretend phone | Done |
| Security | Done: settings, known holes, careful scan | Done for the app file | Done for the app file |
| Privacy | Done | Done | Done |
| Search engines, installable web app | Done | Google Play rules: done | App Store rules: done |
| Source code: unit tests, broken files, known holes, secrets | Done, for a project folder | The same | The same |
| Usability, first impression, legal advice, full penetration test | Needs people. The report has a checklist | The same | The same |

## What is worth building next

Ordered by what it gives for the work it needs.

| | Feature | Why | Needs |
|---|---|---|---|
| 1 | **Run apps on a real phone or emulator** | Most Android tests above are ready but have only met a pretend phone. This is also what pCloudy is mainly bought for | An Android phone with a cable, or a computer that can run Google's emulator |
| 2 | **Repeat a finding before reporting it** | A problem that shows up only once is often chance. Fewer false alarms means more trust | Nothing |
| 3 | **Proof for every problem** | A picture with the place marked, and the technical log, so that a developer can start at once | Nothing |
| 4 | **Test by itself every night, and send a message when something breaks** | Problems are found before customers find them | A computer that stays on, and an e-mail or chat address |
| 5 | **Spelling check** | Cheap, and everybody sees such mistakes | Word lists for each language |
| 6 | **AI help** | Explains problems, writes journeys from one sentence, and explores like a new visitor. Fixed rules keep deciding what counts as a problem | An AI account; costs a little per run |
| 7 | **Share a report by link** | Now a report is sent as a ZIP or PDF file | A server |
| 8 | **iPhone apps while they run** | Today only the app file is checked | A Mac, or rented phones |
| 9 | **Many real phones** | Every brand behaves a little differently | Rented phones, for example from pCloudy or BrowserStack |
| 10 | **Accounts and teams** | Only if other people will use or buy it | A server, and an owner for safety and support |

## How it stays fast

- Several pages are tested at once in one shared browser. Pages that look slow are timed again alone, so the speed results stay fair.
- Every link is checked once, however many pages use it.
- App files are read directly. A report without a phone takes seconds.
- "Quick test" leaves out everything slow, for use after every small change.
