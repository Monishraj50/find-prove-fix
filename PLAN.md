# Plan: one tool that tests any website or app

## Every testing method, and where it stands

| Method | Websites | Android apps |
|---|---|---|
| Functional and smoke | Works | Phase 1 |
| Clicking through every screen | Works (safe mode) | Phase 1 |
| User journeys (end-to-end) | Works | Phase 1 |
| Links | Works | Not applicable |
| API | Works for calls the pages make | Phase 3 |
| Forms | Works for structure and labels; bad-input testing in Phase 2 | Phase 1 |
| Performance | Works | Download size works; speed, memory and battery in Phase 1 |
| Load | Works, up to 50 users | Not applicable |
| Slow connection | Works | Phase 1 |
| Accessibility | Works | Phase 1 |
| SEO | Works | Not applicable |
| Security | Works for settings, exposed files and cookies | Works for the package |
| Privacy | Phase 3 | Works for permissions |
| Compatibility | Built for Firefox and Safari engine, not yet run in them | Works for Android versions and processors |
| Phone and tablet layout | Works on simulated screens | Phase 1; real phones in Phase 4 |
| Regression and visual | Works | Issue comparison works; visual in Phase 1 |
| Language and region | Phase 3 | Phase 3 |
| Unit and integration | Needs the source code: run the project's own tests in Phase 3 | Same |
| Usability, acceptance, full penetration test | Needs people | Needs people |

## Phases

1. **Run Android apps.** Install the APK on an emulator, tap through every screen, record crashes, freezes, memory and screenshots. Needs a computer with hardware virtualisation.
2. **AI tester.** An AI model chooses what to tap and type, tries bad input, and turns plain-English requests into journeys. Has a cost per run.
3. **Fill the gaps.** API test files, languages, privacy, source-code tests, scheduled runs, PDF and alerts.
4. **iPhone and real devices.** Needs a Mac, plus owned phones or a rented device cloud.
5. **Multi-user product.** Accounts, job queue, cloud storage. Only needed if other people will use it.

## How it stays fast

- Pages are tested four at a time in one shared browser. Pages that look slow are timed again alone, so speed results stay fair.
- Each link is checked once, however many pages use it.
- APKs are checked without starting a phone, so basic problems show up in seconds.
- Next: skip unchanged pages, and run emulators side by side.
