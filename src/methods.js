// Every testing method the tool knows, in report order. The dashboard, the command line, the engine
// and the report all read this list, so nothing can be offered without being run and reported.
const GROUPS = {
  works: 'Does it work?', fast: 'Is it fast and strong?', everyone: 'Can everyone use it?',
  looks: 'Does it look right everywhere?', safe: 'Is it safe and private?', found: 'Can it be found and installed?', code: 'Is the code healthy?',
};

// quick: part of the quick test. permission: only runs when the user confirms they may test the target.
const METHODS = {
  web: [
    { id: 'functional', group: 'works', quick: true, name: 'Pages and scripts', about: 'Every page opens, with no script errors, broken images, dead videos or missing files' },
    { id: 'links', group: 'works', quick: true, name: 'Links', about: 'Every link leads somewhere' },
    { id: 'content', group: 'works', quick: true, name: 'Text and content', about: 'No placeholder text, "undefined", broken characters or empty pages, and correct basic page code' },
    { id: 'clicking', group: 'works', name: 'Clicking every control', about: 'Buttons, menus, tabs and fields react without errors. Nothing is submitted or changed' },
    { id: 'forms', group: 'works', quick: true, name: 'Forms', about: 'Forms refuse empty and wrong input before it is sent' },
    { id: 'journeys', group: 'works', name: 'User journeys', about: 'Your own steps from start to end, such as log in and check out, with a video' },
    { id: 'api', group: 'works', quick: true, name: 'API', about: 'The calls that pages and apps make in the background work, answer quickly and match their description' },
    { id: 'errors', group: 'works', quick: true, name: 'Error handling', about: 'Wrong addresses give a proper error page that reveals nothing technical' },
    { id: 'monkey', group: 'works', name: 'Random use', about: 'Random clicks, keys and scrolling do not break the page' },
    { id: 'speed', group: 'fast', quick: true, name: 'Speed', about: 'Pages appear quickly, do not jump or freeze, and load no more than they need (Core Web Vitals)' },
    { id: 'network', group: 'fast', name: 'Slow phone and connection', about: 'The start page is usable on a mid-range phone with a poor connection' },
    { id: 'load', group: 'fast', permission: true, name: 'Load', about: 'Many visitors at the same time' },
    { id: 'stress', group: 'fast', permission: true, name: 'Stress and spikes', about: 'Raises the number of visitors to find the limit, then checks recovery' },
    { id: 'memory', group: 'fast', name: 'Memory and long use', about: 'Memory does not keep growing while the page is used' },
    { id: 'recovery', group: 'fast', name: 'Recovery from failures', about: 'The page survives when its server, an outside service or the connection fails' },
    { id: 'accessibility', group: 'everyone', quick: true, name: 'Accessibility', about: 'Names for buttons, fields and pictures, readable colors and a clear structure (WCAG 2.2, levels A and AA)' },
    { id: 'keyboard', group: 'everyone', name: 'Keyboard only', about: 'Everything can be reached and seen without a mouse' },
    { id: 'zoom', group: 'everyone', name: 'Zoom and text spacing', about: 'Nothing is cut off at 400% zoom or with wider text' },
    { id: 'personas', group: 'everyone', name: 'Personas', about: 'Different people try to reach the same goals: a newcomer on a phone, an impatient, an older, a blind and a careless person, and one from abroad' },
    { id: 'languages', group: 'everyone', name: 'Languages and regions', about: 'Longer translations fit, right-to-left works, other time zones cause no errors' },
    { id: 'phones', group: 'looks', quick: true, name: 'Phones and tablets', about: 'Layout, tap targets and text size on several screens, upright and sideways' },
    { id: 'browsers', group: 'looks', name: 'Other browsers', about: 'Firefox and the Safari engine show the same page without errors' },
    { id: 'regression', group: 'looks', quick: true, name: 'Changes since the last run', about: 'New and fixed problems, and pages that look different' },
    { id: 'security', group: 'safe', quick: true, name: 'Security settings', about: 'Encryption, the protection a server can switch on, cookies, leaked keys and libraries with known holes' },
    { id: 'scan', group: 'safe', permission: true, name: 'Security scan', about: 'Private files stay private, odd input does no harm, and other sites cannot read data or redirect visitors' },
    { id: 'access', group: 'safe', name: 'Access between accounts', about: 'With two or more logins: no account can open the data or pages of another one, and nobody can without a login' },
    { id: 'privacy', group: 'safe', quick: true, name: 'Privacy', about: 'Trackers and cookies before the visitor agrees or after a "no", sudden questions for location or camera, and a privacy policy' },
    { id: 'seo', group: 'found', quick: true, name: 'Search engines', about: 'Titles and descriptions for search results, the files that guide search engines, and previews of shared links' },
    { id: 'pwa', group: 'found', name: 'Installable web app', about: 'Name, icons and a start without internet, if the site can be installed like an app' },
  ],
  // phone: runs on a connected Android phone or emulator. Everything else reads the app file.
  android: [
    { id: 'package', group: 'works', quick: true, name: 'App file', about: 'Complete, signed, and every declared part exists, so it installs and starts' },
    { id: 'compatibility', group: 'works', quick: true, name: 'New Android versions', about: 'Rules of Android 9 to 16 that make older code crash or stop working' },
    { id: 'start', group: 'works', phone: true, name: 'Install and start', about: 'Installs, starts and stays open without a crash or a freeze' },
    { id: 'clicking', group: 'works', phone: true, name: 'Every screen', about: 'Opens each screen it can find, taps every safe control and takes counters below zero. Finds crashes, freezes and dead buttons' },
    { id: 'forms', group: 'works', phone: true, name: 'Unusual input', about: 'Fields survive empty, very long, too large and odd input without a crash' },
    { id: 'journeys', group: 'works', phone: true, name: 'User journeys', about: 'Your own steps from start to end, such as log in and check out' },
    { id: 'monkey', group: 'works', phone: true, name: 'Random use', about: 'Hundreds of random taps, swipes and keys do not crash the app' },
    { id: 'interruptions', group: 'works', phone: true, name: 'Interruptions', about: 'Turning the phone, leaving and coming back, low memory, battery saver and refused permissions' },
    { id: 'applinks', group: 'works', name: 'Web links into the app', about: 'The website confirms the app, so that its links open the app' },
    { id: 'speed', group: 'fast', phone: true, name: 'Speed', about: 'Start time, and how smoothly lists scroll' },
    { id: 'offline', group: 'fast', phone: true, name: 'Weak or no connection', about: 'The app starts and says something useful without internet. On an emulator also with a slow connection' },
    { id: 'memory', group: 'fast', phone: true, name: 'Memory and long use', about: 'Memory does not keep growing while the app is used' },
    { id: 'size', group: 'fast', quick: true, name: 'App size', about: 'Download size, double files, large pictures and debug information' },
    { id: 'accessibility', group: 'everyone', quick: true, name: 'Accessibility', about: 'Names for buttons and fields, size of buttons and text. More is checked on a phone' },
    { id: 'personas', group: 'everyone', phone: true, long: true, name: 'Personas', about: 'Different people try to reach the same goals: a newcomer, an impatient, an older, a blind and a careless person, and one from abroad' },
    { id: 'textsize', group: 'everyone', phone: true, name: 'Large text and dark theme', about: 'The app survives the largest text size and the dark theme' },
    { id: 'languages', group: 'everyone', quick: true, name: 'Languages', about: 'Missing translations, wrong placeholders, texts that cannot be translated and right-to-left languages' },
    { id: 'screens', group: 'looks', quick: true, name: 'Screen sizes', about: 'Tablets, foldables, turning, sharp pictures and dark theme' },
    { id: 'regression', group: 'looks', quick: true, name: 'Changes since the last run', about: 'New and fixed problems, and screens that look different on the phone' },
    { id: 'security', group: 'safe', quick: true, name: 'Security', about: 'Parts that other apps can start, unencrypted connections, weak encryption and leftovers for developers' },
    { id: 'secrets', group: 'safe', quick: true, name: 'Secrets', about: 'Passwords, keys and private files inside the app' },
    { id: 'privacy', group: 'safe', quick: true, name: 'Privacy', about: 'Personal data the app can reach, trackers and the privacy policy' },
    { id: 'libraries', group: 'safe', quick: true, name: 'Outside libraries', about: 'Libraries with known security holes' },
    { id: 'store', group: 'found', quick: true, name: 'Google Play rules', about: 'Everything the store refuses that can be seen in the file' },
  ],
  // mac: Apple allows running iPhone apps only on a Mac or an iPhone. The report lists these tests as not done.
  ios: [
    { id: 'package', group: 'works', quick: true, name: 'App file', about: 'Complete, signed for real iPhones, and not expired' },
    { id: 'start', group: 'works', mac: true, name: 'Install and start', about: 'Installs, starts and stays open without a crash' },
    { id: 'clicking', group: 'works', mac: true, name: 'Every screen', about: 'Opens each screen and taps every control' },
    { id: 'speed', group: 'fast', mac: true, name: 'Speed and memory', about: 'Start time, smooth movement and memory use' },
    { id: 'size', group: 'fast', quick: true, name: 'App size', about: 'Download size, double files and large pictures' },
    { id: 'accessibility', group: 'everyone', mac: true, name: 'Accessibility', about: 'Names for buttons and fields, large text and VoiceOver' },
    { id: 'languages', group: 'everyone', quick: true, name: 'Languages', about: 'Missing translations and wrong placeholders' },
    { id: 'screens', group: 'looks', quick: true, name: 'Screen sizes', about: 'iPad, turning, split screen and dark theme' },
    { id: 'regression', group: 'looks', quick: true, name: 'Changes since the last run', about: 'New and fixed problems compared with the last test of this app' },
    { id: 'security', group: 'safe', quick: true, name: 'Security', about: 'Unencrypted connections, weak encryption, leftovers for developers and protection of the program' },
    { id: 'secrets', group: 'safe', quick: true, name: 'Secrets', about: 'Passwords, keys and private files inside the app' },
    { id: 'privacy', group: 'safe', quick: true, name: 'Privacy', about: 'Personal data the app can reach, reasons for permissions and trackers' },
    { id: 'libraries', group: 'safe', quick: true, name: 'Outside libraries', about: 'JavaScript libraries with known security holes' },
    { id: 'store', group: 'found', quick: true, name: 'App Store rules', about: 'Everything Apple refuses that can be seen in the file' },
  ],
  code: [
    { id: 'owntests', group: 'code', permission: true, name: 'The project\'s own tests', about: 'Runs the unit and integration tests that the developers wrote' },
    { id: 'syntax', group: 'code', quick: true, name: 'Broken files', about: 'Program and settings files that cannot be read' },
    { id: 'dependencies', group: 'safe', quick: true, name: 'Outside libraries', about: 'Libraries with known security holes, for Node.js projects' },
    { id: 'secrets', group: 'safe', quick: true, name: 'Secrets', about: 'Passwords, keys and private files that lie in the project' },
    { id: 'upkeep', group: 'code', quick: true, name: 'Care of the project', about: 'Tests, instructions, automatic checks and forgotten notes' },
    { id: 'regression', group: 'looks', quick: true, name: 'Changes since the last run', about: 'New and fixed problems compared with the last test' },
  ],
};

/**
 * Decides which methods run. Returns Map(id -> { on, note }).
 * choice: { only: [ids], skip: [ids], quick, authorized, phone }
 */
function choose(kind, { only, skip = [], quick, authorized, phone } = {}) {
  const known = METHODS[kind].map((m) => m.id);
  const wrong = [...(only || []), ...skip].filter((id) => !known.includes(id));
  if (wrong.length) throw new Error(`Unknown test method: ${wrong.join(', ')}. Choose from: ${known.join(', ')}`);
  return new Map(METHODS[kind].map((m) => {
    if (only ? !only.includes(m.id) : skip.includes(m.id)) return [m.id, { on: false, note: 'Not chosen' }];
    if (m.permission && !authorized) return [m.id, { on: false, note: kind === 'code' ? 'Needs your permission, because it runs programs from the project' : 'Needs your confirmation that you may test this site' }];
    if (m.mac) return [m.id, { on: false, note: 'Needs a Mac with Xcode or an iPhone. Not part of this version' }];
    if (m.phone && !phone) return [m.id, { on: false, note: 'Needs a connected Android phone or emulator' }];
    if (quick && !only && !m.quick && (!m.phone || m.long)) return [m.id, { on: false, note: 'Not part of the quick test' }];
    return [m.id, { on: true, note: '' }];
  }));
}

/** The tests that will run, to show the progress. */
const planned = (chosen) => [...chosen].filter(([, m]) => m.on).map(([id]) => id);

module.exports = { GROUPS, METHODS, choose, planned };
