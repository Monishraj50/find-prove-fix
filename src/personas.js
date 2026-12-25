// Personas: different kinds of people who try to reach the same goals. They follow fixed rules, so every run gives the same result.

/**
 * What people do differently. When somebody gets stuck, each habit is tried alone, to find the one that is the reason.
 * words: how it can be written for own personas. level, stuck and fix: the finding when this habit is the reason.
 * by: how to do the same by hand. with: a habit that this one needs to show an effect.
 */
const HABITS = {
  phone: { name: 'phone', by: 'Use a phone, or make the window 390 pixels wide', words: '(i|smart)?phone|mobile( phone)?', kinds: ['web'], level: 'critical', stuck: 'Goal cannot be reached on a phone', fix: 'Open the page 390 pixels wide and repeat the step. Everything the goal needs must be there, visible and free.' },
  small: { name: 'small phone', by: 'Use a small phone, or make the window 360 pixels wide', words: '(small|old|cheap) (phone|mobile)', kinds: ['web'], level: 'major', stuck: 'Goal cannot be reached on a small phone', fix: 'Open the page at 360 x 640 pixels and repeat the step. Everything the goal needs must be there, visible and free.' },
  tablet: { name: 'tablet', by: 'Use a tablet, or make the window 820 pixels wide', words: 'tablet|ipad', kinds: ['web'], level: 'major', stuck: 'Goal cannot be reached on a tablet', fix: 'Open the page 820 pixels wide and repeat the step.' },
  dark: { name: 'dark theme', by: 'Switch the device to the dark theme', words: 'dark( mode| theme)?', kinds: ['web', 'android'], level: 'major', stuck: 'Goal cannot be reached with the dark theme', fix: 'Switch the device to the dark theme and repeat the step.' },
  large: { name: 'large text', by: 'Zoom to 200%. On a phone, set the display to its largest size', words: '(large|big|larger) (text|letters|font)|zoom', kinds: ['web', 'android'], level: 'major', stuck: 'Goal cannot be reached with large text', fix: 'Enlarge everything to 200% and repeat the step. Texts must wrap, and fixed bars and pop-ups must leave enough room (WCAG 1.4.4).', android: { by: 'Choose the largest text size in the settings of the phone' } },
  slow: { name: 'slow connection', by: 'Open the developer tools (F12), tab Network, and choose a slow connection', words: '(slow|weak|poor) (connection|internet|network)', kinds: ['web', 'android'], level: 'major', stuck: 'Goal cannot be reached on a slow connection', fix: 'Send less at the start, load the important parts first, and show that something is happening.', android: { by: 'Give the phone a slow connection (in the emulator: Extended controls, Cellular, EDGE)' } },
  keys: { name: 'keyboard and spoken names only', by: 'Put the mouse away and use only Tab, Enter and Space', words: 'keyboard( only)?|screen ?reader|blind', kinds: ['web', 'android'], level: 'major', stuck: 'Goal cannot be reached with the keyboard alone', fix: 'Use real buttons, links and labels. They work with the keyboard and with screen readers without extra work (WCAG 2.1.1).', android: { name: 'spoken names only', by: 'Switch on TalkBack, the screen reader of Android', stuck: 'Goal cannot be reached with spoken names alone', fix: 'Give every button and picture that can be tapped a name with android:contentDescription, and every field a hint.' } },
  translated: { name: 'translated page', by: 'Let the browser translate the page into another language', words: 'translat(ed|ion)( page)?|other language', kinds: ['web'], level: 'major', stuck: 'Goal cannot be reached when the browser translates the page', fix: 'Put texts that change into an element of their own, such as <span>. React, Vue and others lose track of bare texts when a browser translates the page.' },
  accents: { name: 'accents in the name', by: 'Write the name as Zoë O\'Brien-Šimić', words: 'accents?( in the name)?|foreign name', kinds: ['web'], level: 'major', stuck: 'Goal cannot be reached with an accent in the name', fix: 'Allow every letter, apostrophes and hyphens in names, and use UTF-8 everywhere.' },
  zone: { name: 'other time zone and region', by: 'Set the device to another time zone, such as Los Angeles', words: '(other |far )?(time ?zone|region)( and region)?|abroad', kinds: ['web', 'android'], level: 'major', stuck: 'Goal cannot be reached from another region', fix: 'Do not read back dates or numbers that were formatted for people. Use ISO dates and plain numbers in code.' },
  taps: { name: 'taps twice', by: 'Tap every button twice quickly', words: '(taps|clicks) twice|double (taps?|clicks?)|impatient', kinds: ['web', 'android'], with: 'slow', level: 'major', stuck: 'Goal cannot be reached after a double tap', fix: 'Switch the button off after the first tap, and let the server answer a second identical request like the first one.' },
  back: { name: 'goes back and forward', by: 'Go back after a step, and then forward again', words: 'goes back( and forward| and again)?', kinds: ['web', 'android'], level: 'major', stuck: 'Goal cannot be reached after going back', fix: 'Give every step an address of its own, lead to a normal page after a form was sent, and remember what was typed.', android: { name: 'goes back and again', by: 'Go back after a step, and then do the step again' } },
  pause: { name: 'breaks of 5 minutes', by: 'Take a break of 5 minutes before the last step', words: '(takes )?(a )?breaks?( of 5 minutes)?|slow( person)?', kinds: ['web', 'android'], level: 'major', stuck: 'Goal cannot be reached after a break of 5 minutes', fix: 'Keep what was typed, warn before the time is over, and let people ask for more time (WCAG 2.2.1).', android: { name: 'leaves the app for a while', by: 'Leave the app before the last step, use other apps for a while, and come back', stuck: 'Goal cannot be reached after leaving the app for a while', fix: 'Save what was typed when the app goes to the background, and show it again.' } },
  mistakes: { name: 'makes mistakes', by: 'Make a mistake in a field first, such as an e-mail address without @, and correct it afterwards', words: '(makes )?(mistakes|typos)|careless', kinds: ['web', 'android'], level: 'major', stuck: 'Goal cannot be reached after a mistake was corrected', fix: 'Keep the form open, mark the wrong field, keep everything else, and accept the corrected form.' },
  guest: { name: 'no account', by: 'Use a private window, without logging in', words: 'no account|(first|1st)[- ]time|new', kinds: ['web', 'android'], level: 'major', stuck: 'Goal cannot be reached without an account', fix: 'Let people do this without an account, or tell them early that they need one.', android: { by: 'Install the app anew, so that it knows nobody' } },
};

const PERSONAS = {
  newcomer: { name: 'First-time visitor', about: 'Uses a phone and has no account', habits: ['phone', 'guest'], finds: 'Missing parts on phones, long ways, pop-ups' },
  impatient: { name: 'Impatient person', about: 'Slow connection, taps twice, goes back', habits: ['small', 'slow', 'taps', 'back'], finds: 'Double orders, lost input' },
  older: { name: 'Older person', about: 'Large text, takes breaks', habits: ['large', 'pause'], finds: 'Hidden buttons, a login that ends too early' },
  blind: { name: 'Blind person', about: 'Uses only the keyboard and spoken names', habits: ['keys'], finds: 'Buttons without a name, results nobody reads out' },
  careless: { name: 'Careless person', about: 'Makes mistakes while typing', habits: ['mistakes'], finds: 'Missing error messages, input that is lost' },
  abroad: { name: 'Person abroad', about: 'Other time zone, accents in the name, translated page', habits: ['zone', 'accents', 'translated'], finds: 'Wrong dates, refused names, broken pages' },
};
const ABOUT_APP = { newcomer: 'Has no account and has never opened the app', blind: 'Uses only what a screen reader says', abroad: 'Other time zone' };

/** Name and description of a habit for this kind of product. */
const habit = (id, kind = 'web') => ({ ...HABITS[id], ...HABITS[id][kind] });
/** The built-in personas for a website or an Android app. */
const builtIn = (kind = 'web') => Object.entries(PERSONAS).map(([id, p]) => ({ id, ...p, ...(kind === 'android' && ABOUT_APP[id] && { about: ABOUT_APP[id] }), habits: p.habits.filter((h) => HABITS[h].kinds.includes(kind)) }));

/** "Rosa: phone, large text" -> { name, habits }. One persona per line. */
function parseOwn(text, kind) {
  return String(text || '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((line, i) => {
    const all = Object.entries(HABITS).filter(([, h]) => h.kinds.includes(kind)), help = `Write for example "Rosa: large text, slow connection". Possible: ${all.map(([id]) => habit(id, kind).name).join(', ')}`;
    const [, name, list] = line.match(/^([^:]{1,60}):\s*(.+)$/) || [];
    if (!name) throw new Error(`Persona "${line}" is not understood. ${help}`);
    const habits = [...new Set(list.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
      const [id] = all.find(([k, h]) => habit(k, kind).name === x.toLowerCase() || new RegExp(`^(?:${h.words})$`, 'i').test(x)) || [];
      if (!id) throw new Error(`"${x}" of the persona "${name.trim()}" is not understood. ${help}`);
      return id;
    }))];
    if (habits.filter((h) => /^(phone|small|tablet)$/.test(h)).length > 1) throw new Error(`The persona "${name.trim()}" can use only one device`);
    return { id: `own-${i + 1}`, name: name.trim(), habits };
  });
}

/** Who takes part. chosen: ids of built-in personas, nothing means all of them. own: text with own personas. */
function choosePeople(kind, chosen, own) {
  const all = builtIn(kind), wrong = (chosen || []).filter((id) => !all.some((p) => p.id === id));
  if (wrong.length) throw new Error(`Unknown persona: ${wrong.join(', ')}. Choose from: ${all.map((p) => p.id).join(', ')}. Your own ones are written like "Rosa: large text, slow connection"`);
  return [...all.filter((p) => !chosen || chosen.includes(p.id)), ...parseOwn(own, kind)];
}

module.exports = { HABITS, habit, builtIn, choosePeople };
