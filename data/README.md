`js-vulnerabilities.json` is a shortened copy of the vulnerability list of the [Retire.js project](https://github.com/RetireJS/retire.js)
by Erlend Oftedal and contributors, used under the Apache License 2.0 (see `LICENSE`). Changes: only the fields this tool needs were kept.
Run `npm run update-data` now and then to get the newest list.

What is known about holes in Android libraries is written directly in `src/apps/android-code.js`, because only few libraries can
be recognised inside an app. Sources, checked on 23 December 2026: the open database [OSV](https://osv.dev) and the change
logs of the libraries themselves. Libraries of Node.js projects are looked up at the npm service during the test.
