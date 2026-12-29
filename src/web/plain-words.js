// The rules of axe-core in everyday words: what is wrong and how to fix it.
// A third value of 1 adds the exact words of axe-core, because they name the setting that is wrong.
const WORDS = {
  // names and descriptions
  'button-name': ['Buttons without a name', 'Blind people hear only "button". Put a text in the button or add aria-label.'],
  'input-button-name': ['Form buttons without a name', 'Blind people hear only "button". Add a value, for example value="Send".'],
  'link-name': ['Links without a name', 'Blind people hear only "link". Put a text in the link or add aria-label.'],
  label: ['Input fields without a label', 'Add a <label> to each field, so that blind people hear what to type.'],
  'select-name': ['Choice lists without a label', 'Add a <label> to each <select>.'],
  'label-title-only': ['Label is only shown when the mouse is over the field', 'Show a <label> next to the field.'],
  'form-field-multiple-labels': ['Field with several labels', 'Keep one <label> for each field. Screen readers read only one of them.'],
  'label-content-name-mismatch': ['Spoken name differs from the visible text', 'Use the visible words in aria-label too. People who speak to their device need this.'],
  'image-alt': ['Images without a description', 'Add an alt text that says what the image shows. Use alt="" if it is only decoration.'],
  'input-image-alt': ['Image buttons without a name', 'Add an alt text that says what the button does.'],
  'area-alt': ['Clickable parts of an image without a name', 'Add an alt text to each <area> that says where it leads.'],
  'role-img-alt': ['Graphics without a description', 'Add an aria-label that says what the graphic shows.'],
  'svg-img-alt': ['SVG graphics without a description', 'Add a <title> inside the SVG or an aria-label.'],
  'object-alt': ['Embedded objects without a description', 'Add a text inside <object> or an aria-label.'],
  'image-redundant-alt': ['Image text repeats the text next to it', 'Use alt="" if the text next to the image already says the same.'],
  'frame-title': ['Embedded pages without a name', 'Add a title to each <iframe>, for example title="Map".'],
  'frame-title-unique': ['Several embedded pages have the same name', 'Give each <iframe> its own title.'],
  'summary-name': ['Fold-out areas without a name', 'Put a text in <summary>.'],
  'aria-command-name': ['Self-made buttons or links without a name', 'Put a text in them or add aria-label.'],
  'aria-input-field-name': ['Self-made input fields without a label', 'Add aria-label, or aria-labelledby with the id of the label.'],
  'aria-toggle-field-name': ['Self-made switches without a name', 'Add aria-label, or put a text in them.'],
  'aria-tab-name': ['Tabs without a name', 'Put a text in each tab or add aria-label.'],
  'aria-dialog-name': ['Dialog windows without a name', 'Add aria-label, or aria-labelledby with the id of the heading.'],
  'aria-tooltip-name': ['Hint without a text', 'Put a text in the element with role="tooltip".'],
  'aria-treeitem-name': ['Entries of a tree without a name', 'Put a text in each entry or add aria-label.'],
  'aria-meter-name': ['Meters without a name', 'Add an aria-label that says what is measured.'],
  'aria-progressbar-name': ['Progress bars without a name', 'Add an aria-label that says what is going on.'],
  // seeing, hearing and moving
  'color-contrast': ['Text is hard to read on its background', 'Use a darker text on a lighter background, or the other way round.'],
  'link-in-text-block': ['Links look like the text around them', 'Underline links in a text, so that people who cannot see the color find them.'],
  'meta-viewport': ['Zooming is switched off', 'Remove user-scalable=no and maximum-scale from the viewport tag.'],
  'meta-viewport-large': ['Zooming is limited', 'Allow at least 500%: remove maximum-scale from the viewport tag.'],
  'css-orientation-lock': ['Page works in one screen direction only', 'Remove the rotation from the style sheet, so that people can turn the screen.'],
  'avoid-inline-spacing': ['Space between letters and lines cannot be changed', 'Remove !important from letter-spacing, word-spacing and line-height in style attributes.'],
  blink: ['Text blinks', 'Remove <blink>. Many people cannot read blinking text.'],
  marquee: ['Text moves by itself', 'Remove <marquee>. Many people cannot read moving text.'],
  'meta-refresh': ['Page reloads by itself', 'Remove the automatic reload. It interrupts people who need more time.'],
  'no-autoplay-audio': ['Sound starts by itself', 'Let people start it themselves, or add a button that stops it.'],
  'audio-caption': ['Sound without a written version', 'Offer the spoken words as text.'],
  'video-caption': ['Videos without subtitles', 'Add subtitles with a <track>.'],
  // keyboard
  'scrollable-region-focusable': ['Keyboard cannot scroll an area', 'Add tabindex="0" to the area that scrolls.'],
  'frame-focusable-content': ['Keyboard cannot reach an embedded page', 'Remove tabindex="-1" from the <iframe>.'],
  tabindex: ['Keyboard jumps in an unexpected order', 'Remove tabindex values above 0 and put the elements in the right order.'],
  'nested-interactive': ['Something to click sits inside something else to click', 'Put links and buttons next to each other, not into each other.'],
  'server-side-image-map': ['Image can only be used with a mouse', 'Replace the image map with normal links.'],
  accesskeys: ['Two shortcuts use the same key', 'Give each accesskey its own key.'],
  bypass: ['Menu cannot be skipped', 'Put the content into <main>, or add a link "Skip to content" at the top.'],
  'skip-link': ['Link that skips the menu leads nowhere', 'Let it point to the id of the main area.'],
  'focus-order-semantics': ['Keyboard stops at something that is no control', 'Use a real <button> or <a>, or remove tabindex.'],
  // language, titles and headings
  'document-title': ['Page has no title', 'Add a <title> that says what the page is about.'],
  'html-has-lang': ['Page language is not set', 'Add lang="en" (or your language) to the <html> tag.'],
  'html-lang-valid': ['Page language is not a known language', 'Use a correct code in the <html> tag, for example lang="en".'],
  'html-xml-lang-mismatch': ['Page names two different languages', 'Use the same language in lang and xml:lang.'],
  'valid-lang': ['Unknown language code inside the page', 'Use a correct code, for example lang="fr".'],
  'empty-heading': ['Empty headings', 'Put a text in the heading or remove it.'],
  'heading-order': ['Headings skip a level', 'Use <h2> below <h1> and <h3> below <h2>.'],
  'page-has-heading-one': ['Page has no main heading', 'Add one <h1> heading.'],
  'p-as-heading': ['Heading is only bold text', 'Use <h2> or <h3>, so that screen readers know that it is a heading.'],
  // lists and tables
  list: ['A list is built wrongly', 'Put only <li> directly into <ul> and <ol>.'],
  listitem: ['List entries without a list', 'Put each <li> into <ul> or <ol>.'],
  'definition-list': ['A list of terms is built wrongly', 'Put only <dt> and <dd> into <dl>, first the term, then its meaning.'],
  dlitem: ['Terms without a list', 'Put <dt> and <dd> into <dl>.'],
  'td-has-header': ['Large table without headings', 'Use <th> for the headings of columns and rows.'],
  'td-headers-attr': ['Table cells point to a wrong heading', 'Correct the headers attribute: it needs the id of a <th> in the same table.'],
  'th-has-data-cells': ['Table heading without cells', 'Check which cells belong to this <th>.'],
  'empty-table-header': ['Empty table headings', 'Put a text in each <th>, or use <td> for an empty corner.'],
  'table-fake-caption': ['Title of a table is only a cell', 'Use <caption> for the title.'],
  'table-duplicate-name': ['Table has the same title twice', 'Keep the <caption> and change or remove the summary.'],
  'scope-attr-valid': ['Table heading with a wrong scope', 'Use scope="col" or scope="row" on a <th>.'],
  // the areas of a page
  region: ['Content outside of the main areas', 'Put all content into <header>, <nav>, <main> or <footer>, so that screen readers can jump to it.'],
  'landmark-one-main': ['Main area is not marked', 'Put the content into <main>, so that screen readers can jump to it.'],
  'landmark-no-duplicate-main': ['Page has several main areas', 'Keep one <main>.'],
  'landmark-no-duplicate-banner': ['Page has several headers', 'Keep one <header> for the whole page.'],
  'landmark-no-duplicate-contentinfo': ['Page has several footers', 'Keep one <footer> for the whole page.'],
  'landmark-main-is-top-level': ['Main area sits inside another area', 'Take <main> out of <nav>, <aside>, <header> or <footer>.'],
  'landmark-banner-is-top-level': ['Header sits inside another area', 'Take the <header> of the page out of the other area.'],
  'landmark-contentinfo-is-top-level': ['Footer sits inside another area', 'Take the <footer> of the page out of the other area.'],
  'landmark-complementary-is-top-level': ['Side area sits inside another area', 'Take <aside> out of the other area.'],
  'landmark-unique': ['Two areas of the page have the same name', 'Give each <nav>, <aside> or <section> its own aria-label.'],
  // what screen readers are told
  'aria-hidden-body': ['Whole page is hidden from blind people', 'Remove aria-hidden="true" from <body>.'],
  'aria-hidden-focus': ['Keyboard reaches something that is hidden from blind people', 'Remove aria-hidden, or take the element out of the keyboard order as well.'],
  'aria-text': ['Something to click is announced as plain text', 'Remove role="text" from the element around it.'],
  'aria-allowed-attr': ['Setting for screen readers does not fit the element', 'Remove it, or use the element it belongs to.', 1],
  'aria-prohibited-attr': ['Setting for screen readers is not allowed here', 'Remove it, or give the element a fitting role.', 1],
  'aria-conditional-attr': ['Setting for screen readers contradicts the element', 'Remove it. The browser already tells screen readers the state.', 1],
  'aria-required-attr': ['Setting for screen readers is missing', 'Add it, or use the normal HTML element, which needs none.', 1],
  'aria-valid-attr': ['Unknown setting for screen readers', 'Correct the spelling of the aria attribute.', 1],
  'aria-valid-attr-value': ['Setting for screen readers has a wrong value', 'Correct the value of the aria attribute.', 1],
  'aria-roles': ['Unknown role for screen readers', 'Correct the role, or use the normal HTML element.', 1],
  'aria-allowed-role': ['Role does not fit the element', 'Remove the role, or use a neutral <div>.', 1],
  'aria-deprecated-role': ['Outdated role for screen readers', 'Use its replacement or the normal HTML element.', 1],
  'aria-required-children': ['Self-made list, menu or table without its parts', 'Give the parts inside it the right role.', 1],
  'aria-required-parent': ['Part of a self-made list, menu or table stands alone', 'Put it into an element with the right role.', 1],
  'aria-roledescription': ['Description of a role without a role', 'Give the element a role, or remove aria-roledescription.'],
  'aria-braille-equivalent': ['Text for braille without a spoken text', 'Add aria-label or aria-roledescription as well.'],
  'presentation-role-conflict': ['Element is called decoration, but can be used', 'Remove role="none" or role="presentation" from it.'],
  'duplicate-id-aria': ['Two elements share one id', 'Give each its own id. Labels point to the wrong element otherwise.', 1],
  'autocomplete-valid': ['Browser cannot fill in a field by itself', 'Use a correct autocomplete value, for example email or name.'],
  // what the check cannot see
  'frame-tested': ['An embedded page was not checked', 'Test the embedded page at its own address.'],
  'hidden-content': ['Hidden parts were not checked', 'Open them and test again.'],
};

/** A rule that is not in the list keeps the words of axe-core. */
const title = (rule) => WORDS[rule.id]?.[0] || rule.help;

/** What to do about one finding of axe-core. */
function advice(rule) {
  const [, fix, exact] = WORDS[rule.id] || [, '', 1], node = rule.nodes[0], look = `See ${rule.helpUrl.split('?')[0]}`;
  const contrast = node.any.find((c) => c.data?.contrastRatio)?.data; // {fgColor, bgColor, contrastRatio, expectedContrastRatio}
  const figures = contrast ? `The contrast of ${contrast.fgColor} on ${contrast.bgColor} is ${contrast.contrastRatio}. It should be at least ${parseFloat(contrast.expectedContrastRatio)}.` : '';
  const words = exact ? `${node.failureSummary.split('\n').slice(1, 3).map((s) => s.trim()).filter(Boolean).join('. ')}.` : '';
  return [fix, figures, words, look].filter(Boolean).join(' ');
}

module.exports = { title, advice, WORDS };
