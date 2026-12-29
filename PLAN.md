# Plan

QA Tester gets a website, an app or a folder with source code and gives back one report. This page says which kinds of
testing it covers, what is missing, and what is worth building next.

## Every kind of testing, and where it stands

**Done** means that the test exists, finds a planted mistake and stays silent on a clean example.
**Emulator** means the same, checked on the real Android 8, 11 and 16 in Google's emulator, which is a phone inside the
computer. It was done with the shop app of this project and with free apps made in different ways: classic Android, Compose,
Flutter and web pages inside an app. These tests still have to prove themselves on phones in the hand.

| Kind of testing | Websites | Android apps | iPhone apps |
|---|---|---|---|
| Functional and smoke | Done | Emulator | Needs a Mac |
| Clicking through every screen, also behind a login | Done, reads only | Emulator | Needs a Mac |
| User journeys, start to end | Done, with video | Emulator, with video | Needs a Mac |
| Personas: newcomers, impatient, older, blind and careless people, and people abroad | Done, with video | Emulator, with video | Needs a Mac |
| Forms and wrong input | Done | Emulator | Needs a Mac |
| Random use (monkey) | Done | Emulator | Needs a Mac |
| API | Done: calls of the page, own list, OpenAPI | Test the API's address as a website | The same |
| Error handling and recovery | Done | Emulator: freezes, no connection, interruptions, battery saver | Needs a Mac |
| Sound, video and basic page code | Done | By hand | By hand |
| Installing, and updating over an older version | Does not apply | Installing: emulator. Updating: by hand | By hand |
| Speed | Done | Emulator; size without a phone | Size only |
| Slow phone and slow connection | Done | Emulator; on a phone in the hand by hand | Needs a Mac |
| Load, stress and spikes | Done | Test the app's server as a website | The same |
| Memory and long use | Done | Emulator | Needs a Mac |
| Accessibility | Done | Done for the app file; emulator for large text and dark theme | Needs a Mac |
| Keyboard and zoom | Done | Does not apply | Does not apply |
| Languages and regions | Done | Done | Done |
| Phones, tablets, browsers | Done: 5 screens, 3 browser engines, all simulated | Done for the app file | Done for the app file |
| Changes since the last run, also in pictures | Done | Done; pictures: emulator | Done |
| Security | Done: settings, known holes, careful scan | Done for the app file | Done for the app file |
| Access between accounts | Done: two customers, an admin and nobody; reads only | Test the app's server as an API | The same |
| Privacy | Done: before and after the visitor's choice, sudden questions for location or camera | Done | Done |
| Search engines, installable web app | Done | Google Play rules: done | App Store rules: done |
| Source code: unit tests, broken files, known holes, secrets | Done, for a project folder | The same | The same |
| Usability, first impression, legal advice, full penetration test | Needs people. The report has a checklist | The same | The same |

## What is worth building next

Ordered by one question: will somebody fix a real problem sooner because of this?

| | Feature | Why | Needs |
|---|---|---|---|
| 0 | **Run the phone tests on phones in the hand** | The Android tests work on real Android systems in Google's emulator. Phones from Samsung, Xiaomi and others have their own windows and rules, and only a real phone shows real speed | An Android phone with a cable, or phones rented by the minute |
| 1 | **Spelling check** | Cheap, and everybody sees such mistakes | Word lists for each language |
| 2 | **Record a journey** | Click through the site once, and the tool writes the steps | Nothing |
| 3 | **Update an app over its older version** | Data and login must survive the update | Step 0, and the older app file |
| 4 | **Connection for AI assistants (MCP)** | Claude or Cursor can start a test, read the report and repair the code | Nothing |
| 5 | **The pipeline for GitLab, Jenkins and others** | The parts that decide, remember and write the message are ready. Each service only needs its own way in | Somebody who uses one of them |
| 6 | **Security check of source code** | Finds dangerous lines, such as a database question built from typed text | Nothing |
| 7 | **AI help and AI personas** | Explains problems in simple words, writes journeys from one sentence, and looks for the way to a goal without written steps. Fixed rules keep deciding what counts as a problem | An AI account; costs a little per run |

Built since the first plan: the check between accounts, personas, a second look at every problem (what does not come back is shown
apart and does not count), "This is fine" for problems and for the new look of a page, the proof for every problem (a picture
with the place marked or the lines of code, the exact steps, and the technical details), and the pipeline on GitHub: it tests every change
and every night by itself, stops only for new problems, and writes a message only when something is new.

Later, when other people use it: many real phones (rented by the minute), iPhone apps while they run (a Mac or rented
phones), reports shared by link, accounts and teams. The last two need a server, and then the reports no longer stay on
your own computer.

## How it stays fast

- Several pages are tested at once in one shared browser. Pages that look slow are timed again alone, so the speed results stay fair.
- Every link is checked once, however many pages use it.
- The second look repeats only the tests that found something, and only where they found it. A problem that is on many pages is
  looked at again on three of them.
- The pictures for the proof are taken at the end, so they slow no measurement down. They take two minutes at most.
- A page that hangs holds nothing up. Its script is stopped after 20 seconds, and the test goes on.
- App files are read directly. A report without a phone takes seconds.
- "Quick test" leaves out everything slow, for use after every small change.
