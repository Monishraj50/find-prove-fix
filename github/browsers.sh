# Gets the browsers that this test needs. What the installation writes is only shown when it goes wrong.
cd "$(dirname "$0")/.." || exit 1
export PATH="${QA_FOLDER:+$QA_FOLDER:}$PATH"
log="$RUNNER_TEMP/browsers.log"
get() { npx playwright install --only-shell "$@" $QA_BROWSERS >> "$log" 2>&1; }
start() { "$QA_NODE" github/start-browsers.js $QA_BROWSERS >> "$log" 2>&1; }
# Linux needs more programs, and fonts for all languages. Windows and Mac have both, so there they are only fetched when a browser does not start.
if [ "$RUNNER_OS" = Linux ]; then get --with-deps || get; else get && { start || get --with-deps; }; fi
if [ $? -ne 0 ]; then cat "$log"; echo "::error::The browsers for the test could not be fetched: $QA_BROWSERS"; exit 1; fi
echo "Ready: $QA_BROWSERS"
