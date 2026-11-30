# Live site (potterybytolu.com, WordPress): phone menu fix, Nov 29 2026

**Problem:** the phone menu's items were about 144px tall each, so the menu no longer fitted on one screen and
had to be scrolled; and tapping an item opened the item below it (Classes opened Events & Workshops, and so on).
The menu links themselves were correct.

**Cause:** Elementor's site-wide link style (Site Settings → Typography → Link) has `line-height: 6rlh`. In the
page's stylesheet order it now wins over the menu widget's own `line-height: 20px` while an item is at rest, but
not while it is hovered, focused or touched — so each item was stretched to 144px and shrank to 56px under a
finger, the list jumped up, and the tap landed on the next item. Nobody edited the site settings (last change
June 16) or the header (July 1); the site's generated style files were rebuilt on Nov 19.

**Change made (the only one):** one block at the end of Appearance → Customize → Additional CSS
(`menu-fix-2026-11-29.css`). Every Elementor menu link uses the menu's own compact line height (20px) in every state:
- phone/tablet menu: rows are 56px again, all 9 items fit on one screen, and a tap opens the item under the finger;
- footer links: 36px apart instead of 124px (the footer is 474px tall on a desktop instead of 801px);
- desktop header: 46px items instead of 134px, so the header is its normal height and the underline sits under the
  active item (extended to these two on Nov 30, after a check showed the same setting was stretching them).

The CSS that was there before is unchanged; a copy is in `additional-css-before-2026-11-29.css`.
No links, pages, menus, Elementor settings, snippets or plugins were changed.

**Tested on the live site after the change:** at 360x640, 360x760, 412x915 and 600x960 — the whole menu is on one
screen with no scrolling, every item opens its own page (32 taps), and the About sub-menu opens and works.
Desktop at 1280, 1440 and 1920: menu items are 46px (header) and 36px (footer) and nothing moves on hover.

**To undo:** Appearance → Customize → Additional CSS → delete the block that starts with
`/* Menu fix (Nov 29 2026)` → Publish. (WordPress also keeps earlier versions in that screen's revisions.)

**A cleaner long-term fix (optional, the owner should decide):** set a normal value for Elementor → Site Settings →
Typography → Link → Line height (it is `6rlh`). That removes the cause for every link on the site, but the desktop
header and footer spacing would then need checking by eye.
