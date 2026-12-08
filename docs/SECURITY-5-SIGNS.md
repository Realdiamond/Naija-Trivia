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

## 5. Where the new Pottery by Tolu site stands (first look only)

This is from what was seen in the code while building the site. It is **not** a fresh check, and the last column lists what is still unknown.

| Sign | In place, as far as seen | To confirm in the full check |
|---|---|---|
| 1. Logins | Every admin login attempt is recorded. Repeated failures lock the login. Passwords are stored hashed. | Alerts on many failures or a new device. Two-step login. |
| 2. Database changes | An audit log records admin actions and who did them. Changing the website's email password sends an email to the studio. | Whether new admin accounts, role changes and exports are logged and alerted. Whether the owner can read the audit log in the admin. |
| 3. Performance | Cloudflare logging is switched on. | Alerts when the site is slow or failing. |
| 4. Traffic | Login and public forms are rate limited. Admin forms only accept requests from the site itself. Square payment updates are verified with a signature. | Coverage of every address. Monitoring of exports. Ending a stolen session. |
| 5. Unknown files | Mostly cannot happen on Cloudflare: there is no server folder where someone can drop a file, and code only changes through a deploy. Uploaded photos are stored as files that are never run. | Who can deploy (Cloudflare and GitHub access) and whether those accounts have two-step login. |

The old WordPress site on Hostinger is the type of site sign 5 describes: files and plugins on a server that can be changed.

## 6. Next step

A full security check of the new site against these five signs was requested on 8 December 2026. It is **on hold** until the Hostinger plan has been checked. The check will only read and report; it will not change anything.
