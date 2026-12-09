# Switching on Apple Pay — steps for the studio owner

Google Pay and card payments need nothing from you: they work as soon as Square is connected.
Apple Pay needs one extra step, because Apple wants proof that the website belongs to your Square account.
It takes about 10 minutes, and it is done once per website address.

## What you need

- Your Square login (the account that receives the website's payments).
- Your website admin login (owner account) and its password.
- For testing: an iPhone, or a Mac with Safari, with a card in Apple Wallet.

## Steps

**1. Open Square's developer page**
Go to **developer.squareup.com/apps** and sign in with your Square login.
Click the app used for the website (the website developer can tell you its name).

**2. Choose the mode**
At the top of the page there is a switch between **Sandbox** (testing) and **Production** (real payments).

- For the test website: choose **Sandbox**.
- For the real website, on launch day once potterybytolu.com shows the new site: choose **Production**.

**3. Add the website address**
In the menu on the left, click **Apple Pay**.
Click **Add Sandbox Domain** (in Sandbox) or **Add Domain** (in Production), then type the address:

| Website | Mode | Address to type |
|---|---|---|
| Test website | Sandbox | `potterybytolu-preview.potterybytolu.workers.dev` |
| Real website | Production | `potterybytolu.com` |
| Real website (with www) | Production | `www.potterybytolu.com` |

Type only the address: no `https://` and no `/` at the end.

**4. Download the file Square gives you**
Square offers a file called **apple-developer-merchantid-domain-association**.
Download it and don't rename or open it. Leave the Square page open.

**5. Upload the file on your website**
In a new tab, sign in to the website admin. Go to **Settings → Connections**, then the **Apple Pay and Google Pay** box.

- Under "Verification file", choose the file you downloaded.
- Type your admin password and click **Upload the file**.
- You will see: "Saved. Now go back to Square and click Verify."

The www and non-www addresses share the same website, so you upload the file once. If Square gives a new
file for `www`, upload that one as well (it replaces the old one, and both addresses keep working).

**6. Finish in Square**
Go back to the Square tab and click **Verify** (or **Add**). The address should then show as verified.

**7. Try it**
On an iPhone or a Mac (in Safari), open the website, choose a class, and press Continue.
The black **Apple Pay** button shows above "or pay by card".

- On the test website no money is taken, even though Apple uses your real Wallet card.
- On the real website it is a real payment, so you can refund it from the admin (Finance → Payments).

## If something doesn't work

- **No Apple Pay button.** Use Safari on an Apple device that has a card in Wallet. Chrome on an iPhone also works on recent iPhones.
- **Square says it can't verify.**
  - Check that you uploaded the file to the same website you typed in step 3.
  - Check that you used the right mode (Sandbox for the test site, Production for the real site).
  - Then try **Verify** again.
- **Real website, before launch day.** Square can only check potterybytolu.com once that address shows the new website, so do the Production steps on launch day.
- You can replace the file at any time. **Remove the file** (it needs your password too) switches Apple Pay off.
  Card and Google Pay keep working.
