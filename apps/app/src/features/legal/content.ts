/**
 * The privacy policy and terms in plain words, from what the game does (doc 10 §3). A first
 * version: a Nigerian data-protection lawyer reviews them before launch (doc 10, doc 19 §7),
 * and any change to what we collect or who helps us must be written here too.
 */
export interface LegalPage {
  title: string;
  updated: string;
  intro: string;
  sections: Array<{ heading: string; points: string[] }>;
}

export const PRIVACY: LegalPage = {
  title: 'Privacy Policy',
  updated: '11 November 2026',
  intro:
    'This is what Shey You Sabi? keeps about you, why, who helps us run the game, and what you can do about it. For anything about your data, write to help@sheyyousabi.app.',
  sections: [
    {
      heading: 'What we keep',
      points: [
        'How you sign in: your phone number, your email address, or your Google account’s ID and email, whichever you use. Guests have only an ID for their device.',
        'Your profile: your username, your avatar, your age range (never your date of birth) and, if you choose, your home state.',
        'Your email address, if you sign in with Google or an email code: we keep it to send you a welcome and, when you’ve been away a few days, a reminder, at most one a week. Players under 18 get none.',
        'Your games: answers, scores, times and ratings, so the game works and stays fair.',
        'Your device: its model, the app’s version and, if you allow notifications, a token to send them.',
        'Ads in the Android app come from Google AdMob. They are never personalised. Google may still use your phone’s advertising ID to count and limit how often an ad shows, measure it and stop fraud; you can reset or delete that ID in your phone’s settings. The website shows no ads.',
        'Usage stats, only if you allow them: which screens get used and for how long, under an ID that isn’t your name. Without your OK we keep only what running the game needs, such as when you play.',
        'Purchases: Google Play takes the payment in the Android app, and Paystack on the website (card, bank transfer or USSD). We get a record of what you bought, and on the website the email Paystack sends your receipt to, never your card or bank details. If you stop before paying and tell us why, we keep that too.',
        'Reports and blocks: if you report a player, the reason, any note and where you reported them from; if you block someone, who. Our moderators see who sent a report; the player you report never does.',
        'Your internet (IP) address each time you sign in or the app renews your session, with the country and, in Nigeria, the state it points to. It is only a rough guess: phone networks often show Lagos or Abuja wherever you are. We work it out on our own server from DB-IP’s free data (db-ip.com) and never send your address to anyone for this.',
      ],
    },
    {
      heading: 'Why',
      points: [
        'To run the game and your account, and to answer you when you write to us.',
        'To keep play fair and accounts safe: we look for cheating, such as impossible answer times or one person playing many accounts, and for sign-ins from unusual places.',
        'To count players by country and state.',
        'With your OK: to improve the game from usage stats, and to show ads that suit you.',
      ],
    },
    {
      heading: 'Who helps us',
      points: [
        'Companies that run parts of the game for us: Heroku (our servers), Google (sign-in, Play payments, and ads through Google AdMob), RevenueCat (purchase records), Paystack (website payments), Sentry (crash reports) and Resend (email codes, and welcome and reminder emails). Some of them are outside Nigeria; we use agreements that protect your data when it leaves.',
        'We never sell your data.',
      ],
    },
    {
      heading: 'Ads and young players',
      points: [
        'Shey You Sabi? is for ages 13 and up. Players aged 13 to 17 need a parent or guardian to agree.',
        'Ads are never personalised, for anyone, and are limited to ones suitable for a general audience. Players under 18 are also marked as under age to Google, which adds its own protections.',
      ],
    },
    {
      heading: 'How long we keep it',
      points: [
        'Your account and profile: until you delete your account.',
        'The exact timing of each answer: 180 days.',
        'Each internet address and its place: 180 days after you last used it.',
        'Reports on players: a year after a moderator has dealt with them.',
        'Why you stopped before paying: 13 months.',
        'Usage stats: 13 months, and summaries without your ID for 25 months.',
        'Records of staff looking at player data: 6 years, as the law asks.',
      ],
    },
    {
      heading: 'Your choices',
      points: [
        'See or correct your profile in the app at any time.',
        'Stop welcome and reminder emails in Settings, “Reminder emails”, or with the link at the bottom of any of them. Sign-in codes still come when you ask for one.',
        'Delete your account in Settings, “Delete my account”, or at /delete-account on the web. It is done at once.',
        'For a copy of your data, or to object to how we use it, write to help@sheyyousabi.app. We answer within 30 days.',
        'You can also complain to the Nigeria Data Protection Commission.',
      ],
    },
    {
      heading: 'Changes',
      points: ['If this policy changes, we will tell you in the app before it applies.'],
    },
  ],
};

export const TERMS: LegalPage = {
  title: 'Terms',
  updated: '7 November 2026',
  intro:
    'The rules for playing Shey You Sabi?. By playing, you agree to them. Questions? Write to help@sheyyousabi.app.',
  sections: [
    {
      heading: 'Who can play',
      points: [
        'Anyone aged 13 or older. Players aged 13 to 17 need a parent or guardian to agree.',
        'One account per person. Keep your sign-in to yourself.',
      ],
    },
    {
      heading: 'Play fair',
      points: [
        'No cheating: no bots or scripts, no looking answers up in another tab during ranked games, no second accounts to win against yourself, and no using bugs to get ahead.',
        'If we find cheating we may hide you from leaderboards, warn you, or ban you for a while or for good. You can ask us to look again at help@sheyyousabi.app.',
        'Usernames must not be rude or pretend to be someone else; we may change one that is.',
      ],
    },
    {
      heading: 'Coins',
      points: [
        'Coins are only for the game. They have no cash value and can’t be withdrawn, sold or traded.',
        'Purchases are final, except where the law or Google Play’s refund rules say otherwise. If a website payment went wrong, write to help@sheyyousabi.app and we’ll sort it.',
      ],
    },
    {
      heading: 'Questions and mistakes',
      points: [
        'We check every question against a source, but we can still get one wrong. Report it from the question and we will look.',
      ],
    },
    {
      heading: 'Your account',
      points: [
        'You can delete your account at any time in Settings.',
        'We may suspend an account that breaks these rules.',
      ],
    },
    {
      heading: 'The game as it is',
      points: [
        'We work to keep the game running, but we can’t promise it never stops, and we may change or end features.',
        'If these terms change, we will tell you in the app before they apply.',
      ],
    },
  ],
};
