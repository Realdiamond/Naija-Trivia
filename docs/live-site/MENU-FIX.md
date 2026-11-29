# Live site (potterybytolu.com, WordPress): phone menu fix, Nov 29 2026

**Problem:** on a phone, tapping a menu item opened the item below it (Classes opened Events & Workshops, and so on).
The menu links themselves were correct. Elementor's site-wide link style has `line-height: 6rlh`, and the menu
widget resets the line height to 20px while an item is hovered, focused or touched — so the touched item shrank
(144px → 56px), the list jumped up, and the tap landed on the next item.

**Change made (the only one):** three lines were added at the end of Appearance → Customize → Additional CSS.
They keep each menu item the same height while it is touched. See `menu-fix-2026-11-29.css`.
The CSS that was there before is unchanged; a copy is in `additional-css-before-2026-11-29.css`.
No links, pages, menus, Elementor settings or plugins were changed.

**Tested on the live site after the change:** 9 menu items from the homepage (Pixel 7 size) and 48 taps from
three other pages on iPhone 13 and Galaxy S9+ sizes — every tap opened the page it should. Menu item heights at
rest are the same as before on phone, tablet and desktop.

**To undo:** Appearance → Customize → Additional CSS → delete the block that starts with
`/* Menu fix (Nov 29 2026)` → Publish. (WordPress also keeps the earlier version in that screen's revisions.)

**A cleaner long-term fix (optional, changes the look, so the owner should decide):** Elementor → Site Settings →
Typography → Link → Line height is `6rlh`. That makes every link on the site very tall. Setting a normal value
there would remove the cause, but menu and footer spacing would need to be set again by hand.
