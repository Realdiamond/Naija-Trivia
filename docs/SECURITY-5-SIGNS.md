# 5 Signs Your App Has Been Hacked: video notes

| | |
|---|---|
| Video | "5 Signs Your App Has Been Hacked" |
| By | Amospikins The Tech Prophet (@amospikins on TikTok) |
| Link | https://www.tiktok.com/@amospikins/video/7709828599137783060 |
| Length | 8 min 45 s |
| Posted | 19 November 2026 |
| Notes written | 8 December 2026 |

## About these notes

- They are written from TikTok's own auto-generated captions, so they cover what he **says**. Anything shown only on screen is not included.
- He speaks Nigerian Pidgin and the captions garble some words. The name of the company in his first example could not be read.
- The real incidents he mentions have not been checked.
- Sections 1 to 3 are his points, reworded. Sections 4 to 6 are ours.

## 1. The main message

Your app can look perfect (every page loading, every check green) while a hacker has been inside for two weeks, has made himself an admin account and is downloading your customers' data. A working app is not proof of a safe app.

## 2. The 5 signs

### Sign 1: Unusual login activity

- **What it looks like:** hundreds of failed logins followed by one success, especially from a device or place you don't recognise.
- **How it happens:** attackers try usernames and passwords stolen from other websites. This works because people reuse the same password for years. They also trick staff by pretending to be someone from the company.
- **What to do:**
  - Record every login and registration: success or failure, time, account, device and IP address.
  - Raise an alert on suspicious patterns.
  - Use two-step login.

### Sign 2: Database changes nobody authorised

- **What it looks like:** you created 3 admins and now there are 4.
- **Why it matters:** a hacker may not delete anything. They may change one small thing, such as the account the money is paid to.
- **What to do:**
  - Keep an audit log of sensitive actions: who did it, what changed, when, and whether it worked.
  - Watch new admin accounts, permission changes, changes to who receives payments, and unusual data exports.
  - Owners should not just accept "everything is fine" from the developer. The owner needs to be able to see these things too.

### Sign 3: Sudden performance problems

- **What it looks like:** pages that normally answer in a fraction of a second suddenly take seconds, and the server is working hard.
- **Caution:** it is not always a hacker. Slow database queries and badly written code do this too. But attackers do abuse systems this way.
- **What to do:**
  - Monitor the server, memory and database.
  - Know what "normal" looks like for your app. If you don't know normal, you can't spot abnormal.

### Sign 4: Suspicious traffic

- **What it looks like:** one account suddenly makes 20,000 requests, or keeps exporting customer data, while everything still looks green.
- **His example:** he says the hosting company Railway caught an attack in October 2026 because of an alert about unusual requests.
- **What to do:**
  - Track requests by user, by login and by address.
  - Watch for unusually large exports.
  - Limit how fast anyone can make requests.
  - Check permissions on every request.
  - Remember that a real login session can be stolen, so a logged-in request is not automatically a safe one.

### Sign 5: Files or code you never put there

- **What it looks like:** a file on your server that you did not deploy. He says this is common on WordPress.
- **Why it matters:** it could be a "web shell", a hidden script that lets the attacker run commands on your server. From there they can change the login code, scheduled tasks and settings.
- **What to do:**
  - Compare what is on the server with what you deployed.
  - Review file changes, uploaded files that can run, permissions and settings.
  - Never run a strange file to "see what it does".
  - Keep the evidence and bring in a security professional. A live server is not the place for guesswork.

## 3. His closing points

- These are warning signs, not proof of a hack.
- No system is 100% secure. How safe you are depends partly on how skilled the attacker is.
- AI-built ("vibe coded") apps are a big reason he is raising this.
- An attacker can stay inside a system for a long time without being noticed.
- He says there are about 15 signs in total. Part 2 will cover five more.

## 4. Checklist taken from the video

Questions to ask about any app, one row per sign.

| Sign | Questions to ask |
|---|---|
| 1. Logins | Is every login attempt recorded (success or failure, time, account, device, IP)? Is anyone alerted about many failures or a login from a new device? Is there two-step login? Are repeated failures blocked? |
| 2. Database changes | Is there an audit log of sensitive actions? Is anyone alerted when an admin is added, a permission changes, or payment details change? Are data exports recorded? Can the owner see all of this without the developer? |
| 3. Performance | Is normal speed known? Is anyone alerted when the site becomes slow or the server is overloaded? |
| 4. Traffic | Are requests limited per person? Is every request checked for permission? Are large exports noticed? Can a stolen login session be cut off? |
| 5. Unknown files | Can anyone put a file on the server outside a normal deploy? Is the live code compared with what was deployed? Who has access to deploy, and is that access protected? |

## 5. Where the new Pottery by Tolu site stands (audit of 8 December 2026)

Checked against every row of the checklist, then fixed. "Before" is what the code already did; "Added" is what was built on 8 December 2026 and tested (`tests/e2e/security.cjs`, 70 checks). Live on preview and production since 8 December 2026.

| Sign | Before | Added |
|---|---|---|
| 1. Logins | Every attempt recorded (email, time, address). 5 wrong passwords per address (25 per account) pause that account for 15 minutes. Passwords stored as PBKDF2 hashes. Same answer for unknown emails. | **Device** recorded on every attempt ("Chrome on Android") and its **result** (signed in, wrong password, blocked, wrong code). **2-step login** with an authenticator app (Google or Microsoft Authenticator), 10 one-time **backup codes**, each code usable once, 5 tries per sign-in. **Email to the person** when their account signs in on a new device or a backup code is used. **Email to the owners** (and the person) when an account is blocked for too many wrong passwords (at most once an hour; never for emails that are not admins). A reset link still asks for the code when 2-step is on. |
| 2. Database changes | Audit log of admin changes (who, what, when), never with passwords. | **Settings → Activity log** (owners): every change and every sign-in attempt, filter by person, sensitive rows highlighted. **Emails to the owners** for: new admin invited, invitation accepted, reset link made or used, role changed, admin removed, 2-step login switched off, spreadsheet downloaded, data imported, refund issued, website email password changed. The users page shows who has 2-step login. |
| 3. Performance | Cloudflare logs (one line per request, no personal data). | **Errors and slow pages (over 4 s) counted per hour**. The scheduled job records each run. **Dashboard box "Website health & security"** (errors, slow pages, last scheduled run, failed sign-ins) and a red notice when errors pile up or the job stops. **Email to the owners** at 10 errors in an hour (at most every 6 hours) or 30 slow pages (every 12 hours). |
| 4. Traffic | Login and public forms rate limited. Admin forms only accepted from the site itself. Square notifications checked with a signature. Owner-only pages checked on every request. | **Settings → Your account**: every signed-in device with its address and last use, "Sign out" per device and "Sign out all other devices". **Sessions end after 3 days without use** (and after 14 days at most). Changing the password signs out the other devices. Owners can **sign a person out everywhere** and **switch off a lost 2-step login**. **Spreadsheet downloads limited to 20 an hour** per person, and each one emails the owners. |
| 5. Unknown files | On Cloudflare there is no folder where a file can be dropped; code only changes through a deploy. Uploaded photos are checked by their bytes (JPG, PNG, WebP only), renamed, and never run. | Nothing to add in the code. Protect the accounts that can deploy: **Cloudflare and GitHub with 2-step login**, as few people as possible. For the Hostinger version, see docs/HOSTINGER.md (file check of the app folder). |

### Independent review (same day) and what was changed

A separate security review read the new code looking for ways around 2-step login. It found none, and suggested these, all done:

- **Type your password again** before risky actions when it was not typed in the last 15 minutes: Admin users (invite, reset link, role, remove, switch off someone's 2-step), spreadsheet downloads, imports, and setting up 2-step login. So a stolen browser session alone cannot take over accounts or copy the customer list.
- **10 wrong 2-step codes in an hour** pause the code step for that account for an hour and email the owners and the person (someone who knows the password cannot keep guessing by starting over).
- Switching 2-step login on **signs out the other devices** that were signed in with the password only.
- Accounts that existed before devices were remembered get the **new-device email** too.
- Sign-in records keep only a **fingerprint** of addresses that are not admin accounts (a password typed into the email box by mistake is not stored).
- **Secret links** (calendar connect, setup links) are masked in logs and in the health records, and the error email no longer includes the raw error text.

### If someone loses their phone

- Use one of the backup codes to sign in, then Settings → Your account → set up 2-step login again.
- No backup codes? Another owner opens Settings → Admin users → "Turn off 2-step login" for that person.
- The only owner lost both phone and codes: the web developer runs, with the Cloudflare login,
  `npx wrangler d1 execute DB --remote --env production --command "UPDATE admin_users SET totp_sealed = NULL, totp_on_at = NULL, totp_last_step = NULL, backup_codes = NULL WHERE email = '<owner email>'"`.

### What the owner should do

1. Settings → Your account → **Set up 2-step login** (2 minutes), and keep the backup codes on paper.
2. Ask every staff member to do the same (the users page shows who has).
3. Turn on 2-step login for the **Cloudflare**, **GitHub**, **Hostinger** and **Square** accounts too.

## 6. The Hostinger version (branch `potterybytolu-hostinger`, checked 8 December 2026)

The Hostinger version runs the **same site code**, so everything in section 5 applies to it unchanged: the 70 browser checks
of `tests/e2e/security.cjs` pass on it too. What differs is the layer underneath: a Node.js server, a MariaDB database and a
photo folder on disk (see `docs/HOSTINGER.md`). That layer was checked against the 5 signs by an independent review and by
attack tests (`tests/e2e/hostinger-server.cjs`, 32 checks).

| Sign | What Hostinger changes | What the Hostinger version does |
|---|---|---|
| 1. Logins | On Cloudflare the visitor's address comes from Cloudflare. On Hostinger it comes from Hostinger's proxy, and a visitor can send a fake one. | Any address header a visitor sends (`CF-Connecting-IP`, `X-Real-IP`, extra `X-Forwarded-For` entries) is removed. Only the entry added by Hostinger's proxy is used. **The attack test found that the first version of this did not work: a faked address got through. This was fixed and re-tested.** |
| 2. Database changes | The database server is shared with other Hostinger customers, and the SQL was written for Cloudflare's database. | A test translates every query and has MariaDB itself check it (417 queries). Values are always escaped. Each database connection is checked for the safe settings before use, and closed if anything is uncertain. Database error messages no longer include stored values such as emails or codes before they reach logs or alert emails. Locks are named per database, so another customer cannot block the site. |
| 3. Performance | A small shared server instead of Cloudflare's. | Request size limits: photo upload 12 MB, admin 4 MB, everything else 1 MB, also when the body is sent in pieces. Connection, header and time limits. The existing "errors and slow pages" counters and alert emails work the same. |
| 4. Traffic | Requests for other names, plain http, and the scheduled job now reach our own server. | Only the real address is served; other names are redirected or refused. Plain http goes to https. The 5-minute job needs a long secret and answers "not found" otherwise. The developer-only job address does not exist on the live site. |
| 5. Unknown files | **The big difference:** a hosting account has folders where a file can be dropped, through a stolen hPanel or FTP password or a WordPress hole on the same account. | Every 5 minutes the site compares its own files with the list recorded when that version was installed, and **emails the owners** about any new, changed or removed file, hidden files and links included. The photo folder is outside `public_html`, never runs anything, and is checked on every run: anything that is not a real photo is reported. Optionally, `WATCH_DIRS` also watches other folders (such as `public_html`) for new code files. The lists are kept in the database, not next to the files. |

**Left as they are (low risk, written down):**
- An IPv6 visitor can change address within their own network block, as on Cloudflare.
- Admin search ignores accents (MariaDB's comparison). This only affects search results.

**What the owner should also do on Hostinger:**
- Turn on 2-step login on the Hostinger account.
- Keep WordPress and its plugins updated, or remove WordPress once the new site is live: it is the most likely way in.
- Never give FTP access to anyone who does not need it.
- Turn on hPanel's "Force HTTPS".

## 7. Next step

Repeat this check when the video's part 2 (five more signs) comes out, and after any big change.
