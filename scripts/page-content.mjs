// Text for the inner pages, taken from the exported page copy in content/pages/ (lightly tidied).
// Seeded into D1 (pages + page_sections) so the owner can edit it later in the admin.
// `m('path')` is resolved to a media id by build-seed.mjs.

const TOLU_BIO = [
  'Tolu is a ceramic artist and researcher who has been working with clay since 2005.',
  'Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.',
  'Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay.',
];
const PRICE_NOTE = 'Prices are shown before booking. GST is added at checkout.';

/** Detail pages for classes and events. `book` tells the page which live items to list. */
export const DETAIL_PAGES = [
  {
    slug: 'classes/wheel-throwing', title: '6-Week Wheel Throwing Class', parent: 'classes',
    meta: 'Six-week wheel throwing classes for beginners and intermediate potters in Winnipeg. Small groups of up to 7.',
    heading: 'Wheel *Throwing*', subheading: '6-week class · Beginner and intermediate',
    overview: [
      'You will learn centring, opening, pulling and shaping with structured weekly progress. Every class includes supported practice and practical feedback so you can build consistency.',
      'You will also receive 6 hours of open studio time for practice and trimming only.',
    ],
    facts: [['Duration', '6 weeks'], ['Group size', 'Up to 7'], ['Format', 'Wheel focus']],
    includedTitle: 'What’s included',
    included: ['Step-by-step wheel instruction each week', 'Clay, tools and basic studio materials', 'Hands-on coaching', 'Guidance for trimming and finishing', 'Firing of selected finished pieces', '6 hours of open studio time for practice and trimming'],
    note: 'No previous experience required. This is the best starting point if you want strong fundamentals before moving to intermediate throwing.',
    details: {
      title: 'Course info',
      summary: '6 sessions · 2½ hours each',
      paragraphs: [
        'This six-session course offers a thorough introduction to the fundamentals of wheel throwing. Designed for beginners and intermediate learners, it guides you through the complete process of shaping clay on the pottery wheel, from centring your first piece to creating and glazing your final forms. You’ll receive plenty of one-on-one instruction and personalised guidance throughout the course.',
        'Across the six sessions you’ll learn essential techniques, including centring, pulling walls, shaping cylinders and bowls, trimming and glazing. The course focuses on mugs, bowls and other small forms, with room to experiment with design elements and surface techniques.',
        'Alongside the classes, you receive six extra hours of open studio time, split into three separate two-hour sessions, to practise on your own and strengthen what you learned in class.',
        'The $350 course fee covers clay, glazing materials, six instructional sessions and six hours of open studio time.',
      ],
      policyTitle: 'Refund & rescheduling policy',
      policy: [
        'A full refund is available when you cancel at least 3 weeks before the class start date. We can’t offer refunds for cancellations made less than 3 weeks before the class begins.',
        'We don’t offer class rescheduling, so please make sure you’re available for the scheduled dates.',
      ],
    },
    image: '2026/04/wheel-throwing.webp',
    book: { type: 'cohorts', kinds: ['six_week'] },
  },
  {
    slug: 'classes/wheel-throwing-intermediate', title: 'Intermediate Wheel Throwing', parent: 'classes',
    meta: 'Six-week intermediate wheel throwing class: repetition, proportion, trimming and finishing.',
    heading: 'Wheel Throwing *Intermediate*', subheading: '6-week class · For students who know the basics',
    overview: [
      'Sessions focus on repetition, proportion and controlled shaping. You will work on form families, trimming quality and surface finishing so your work becomes more reliable and intentional.',
      'You will also receive 6 hours of open studio time for practice and trimming only.',
    ],
    facts: [['Duration', '6 weeks'], ['Group size', 'Up to 7'], ['Format', 'Wheel refinement']],
    includedTitle: 'What’s included',
    included: ['Targeted drills for consistency and wall control', 'Instructor critique and technical feedback', 'Form development across functional pieces', 'Trimming and finishing guidance', 'Firing of selected finished pieces'],
    note: 'Best for students who already know the basics and want to build a stronger, more consistent wheel practice.',
    details: {
      title: 'Course info',
      summary: '6 sessions · 2½ hours each',
      paragraphs: [
        'This six-session course offers a thorough introduction to the fundamentals of wheel throwing. Designed for beginners and intermediate learners, it guides you through the complete process of shaping clay on the pottery wheel, from centring your first piece to creating and glazing your final forms. You’ll receive plenty of one-on-one instruction and personalised guidance throughout the course.',
        'Across the six sessions you’ll learn essential techniques, including centring, pulling walls, shaping cylinders and bowls, trimming and glazing. The course focuses on mugs, bowls and other small forms, with room to experiment with design elements and surface techniques.',
        'Alongside the classes, you receive six extra hours of open studio time, split into three separate two-hour sessions, to practise on your own and strengthen what you learned in class.',
        'The $350 course fee covers clay, glazing materials, six instructional sessions and six hours of open studio time.',
      ],
      policyTitle: 'Refund & rescheduling policy',
      policy: [
        'A full refund is available when you cancel at least 3 weeks before the class start date. We can’t offer refunds for cancellations made less than 3 weeks before the class begins.',
        'We don’t offer class rescheduling, so please make sure you’re available for the scheduled dates.',
      ],
    },
    image: '2025/09/20231119_204059-scaled-1.webp',
    book: { type: 'cohorts', levelLike: 'Intermediate' },
  },
  {
    slug: 'classes/hand-building', title: 'Hand Building Class', parent: 'classes',
    meta: 'Hand building pottery class in Winnipeg: pinching, coiling and slab construction. No wheel needed.',
    heading: 'Hand Building *Class*', subheading: 'No wheel needed · All levels',
    overview: ['You will practise pinching, coiling and slab construction with support on shaping, joining and finishing. Each session balances technique demos with project time so you can make work you are proud to keep.'],
    facts: [['Duration', '2½ hours'], ['Group size', 'Up to 8'], ['Format', 'Hand building']],
    includedTitle: 'What’s included',
    included: ['Guided instruction in coil, slab and pinch methods', 'Clay, tools and surface materials included', 'Support for functional and sculptural outcomes', 'Time for texture, detailing and finishing', 'Firing of selected finished pieces'],
    note: 'This is the ongoing hand-building class, separate from the one-off Hand Building Workshop.',
    image: '2026/03/exp-hand-building.webp',
    book: { type: 'cohorts', kinds: ['class'] },
  },
  {
    slug: 'classes/drop-in', title: 'Drop-In Class', parent: 'classes',
    meta: 'A short guided pottery session: make one simple piece and paint it before you leave.',
    heading: 'Drop-In *Class*', subheading: 'Walk-in friendly · Guided session',
    overview: ['A short, guided studio session designed to give you a quick taste of pottery. You’ll make one simple piece during the session, then paint it right away before you leave. An instructor will be in the room to guide you and help as needed.'],
    facts: [['Duration', '1½ hours'], ['Group size', 'Up to 3'], ['Format', 'Guided session']],
    includedTitle: 'What’s included',
    included: ['Guided access to wheel and hand-building stations', 'Studio set up ready on arrival', 'Support from instructors during the session', 'Materials and tools for in-session work'],
    note: 'For complete first-timers, we recommend starting with a beginner class first, then using drop-in sessions for extra practice.',
    image: '2026/04/drop-in.webp',
    book: { type: 'times', serviceSlugs: ['drop-in-class'] },
  },
  {
    slug: 'classes/kids-pottery', title: 'Kids Pottery', parent: 'classes',
    meta: 'One-time hand-building pottery session for children aged 7–14 in Winnipeg.',
    heading: 'Kids Drop-In *Class*', subheading: 'Ages 7–14 · Hand building',
    overview: ['Perfect for children aged 7–14, this one-time pottery session gives young makers the chance to explore clay through a guided hand-building project. Kids learn basic pottery techniques, create their own piece from start to finish, and enjoy a creative experience they can be proud of. No experience needed — just bring your imagination!'],
    facts: [['Duration', '2 hours'], ['Ages', '7–14'], ['Format', 'Hand building']],
    includedTitle: 'What’s included',
    included: ['Step-by-step instruction from experienced pottery teachers', 'All clay, tools and studio materials provided', 'Bisque and glaze firing for completed pieces', 'A welcoming, creative environment'],
    note: 'Looking for a wheel-throwing session for your child? Contact us and we’ll help arrange one.',
    image: '2026/03/exp-family-class.webp',
    book: { type: 'times', serviceSlugs: ['kids-drop-in'] },
  },
  {
    slug: 'classes/paint', title: 'Paint Your Own Pottery', parent: 'classes',
    meta: 'Paint your own pottery with friends, family or colleagues. We glaze and fire your pieces.',
    heading: 'Paint Your Own *Pottery*', subheading: 'All ages · Groups of 2–12',
    overview: [
      'Enjoy a creative Paint Your Own Pottery session with friends, family or colleagues. It works for all skill levels and is best for groups of 2–12 people. Choose from a selection of pottery pieces and personalise them with our range of colours, brushes and painting techniques.',
      'Want a themed session or a specific piece? Let us know and we’ll do our best to accommodate your request. Once your pieces are complete, we glaze and kiln-fire them, ready for collection in about two weeks.',
    ],
    facts: [['Duration', '1½ hours'], ['Group size', 'Up to 5 per booking'], ['Format', 'All ages']],
    includedTitle: 'What’s included',
    included: ['Choice of pottery piece and all painting materials', 'Paints, brushes, aprons and studio supplies', 'Glazing and kiln firing of every finished piece'],
    note: 'For groups of more than 10 people, contact us and we’ll arrange a custom session.',
    image: '2026/03/exp-paint-throwing.webp',
    book: { type: 'times', serviceSlugs: ['paint-your-own-pottery'] },
  },
  {
    slug: 'classes/private-class', title: 'Private & Couples Classes', parent: 'classes',
    meta: 'Private pottery classes for one or two people, including couples date night, in Winnipeg.',
    heading: 'Private & Couples *Classes*', subheading: 'For one or two people · Wheel or hand building',
    overview: [
      'Whether you come as a couple or as two individuals, you’ll be guided step by step through the creative process — focusing on shaping, technique and finishing.',
      'Each session is tailored to your pace, making it perfect for beginners or anyone looking for a relaxed, creative experience together.',
    ],
    facts: [['Duration', '2½ hours'], ['Group size', '1–2 guests'], ['Format', 'Wheel or hand building']],
    includedTitle: 'What’s included',
    included: ['Guided instruction from a professional ceramic artist', 'Hands-on wheel throwing or hand-building', 'Clay, tools and studio materials provided', 'Trimming and finishing guidance', 'Firing of selected finished pieces', 'A relaxed, private studio environment'],
    note: 'Perfect for date nights, friends, or anyone who wants a private pottery experience.',
    image: '2026/03/exp-private-class.webp',
    book: { type: 'times', serviceSlugs: ['couples-date-night', 'private-class-for-two', 'private-class-for-one'] },
  },
  {
    slug: 'classes/open-studio-pass', title: 'Open Studio Pass', parent: 'classes',
    meta: 'A 4-week open studio pass for independent practice in a supported studio.',
    heading: 'Open Studio *Pass*', subheading: '4 weeks · Independent work',
    overview: ['The pass is centred on independent practice. You choose your project pace while working in a supported studio environment with access to core tools, stations and occasional technical check-ins.'],
    facts: [['Duration', '4 weeks'], ['Session length', '2½ hours'], ['Format', 'Independent work']],
    includedTitle: 'What’s included',
    included: ['Open studio access during scheduled blocks', 'Use of shared studio tools and workstations', 'A calm environment for focused making time', 'Light support for practical questions'],
    note: 'Ideal if you already know core techniques and want steady progress through consistent studio time.',
    details: {
      title: 'Pass info',
      summary: '4 weeks · shared studio time',
      paragraphs: [
        'The Open Studio Pass is a 4-week, monthly studio access program for makers who want consistent time to work on their own projects. You’ll have scheduled access to the studio space, tools and equipment, working at the same time as a group of other makers — a fun, motivating environment to focus on your work alongside people of like mind.',
        'This is a self-guided format with no step-by-step instruction, so it suits people who are comfortable working independently and want time to practise, build and improve at their own pace.',
        'Pieces made during the pass are bisque fired and prepared for pickup. If you’d like to glaze your work, our glaze firing service is available for an additional fee.',
      ],
    },
    image: '2026/04/self-guided.webp',
    book: { type: 'times', serviceSlugs: ['open-studio-pass'] },
  },
  {
    slug: 'events/birthday-party', title: 'Birthday Party Pottery', parent: 'events',
    meta: 'Celebrate your birthday with a hands-on pottery party in Winnipeg. Saturday and Sunday sessions.',
    heading: 'Birthday *Party*', subheading: 'Private class · Hand building',
    overview: [
      'Celebrate your day with a creative pottery experience! This 2½-hour private class is designed for adults and works best for groups of 2–6 friends. Together you’ll hand-build mugs, bowls and dip bowls using different hand-building techniques.',
      'Want a special group project? Let us know and we’ll guide you through it. Your pieces will be bisque and glaze-fired, ready for pickup in about two weeks.',
    ],
    facts: [['Duration', '2½ hours'], ['Group size', '10–20 guests'], ['Format', 'All ages']],
    includedTitle: 'Included in the session',
    included: ['Private studio hire for your event', 'All clay, tools, aprons and glaze materials', 'Dedicated instructor for the full booking', 'Bisque and glaze firing of every finished piece', 'Food and drinks welcome, including BYO cake'],
    note: 'For groups of more than 10, or a themed celebration, contact us and we’ll tailor the session before you book.',
    image: '2026/04/birthday-pottery.webp',
    book: { type: 'events', family: 'birthday' },
  },
  {
    slug: 'events/private-group-events', title: 'Private Group Events', parent: 'events',
    meta: 'Private pottery events for corporate teams, hen parties, schools and community groups.',
    heading: 'Private Group *Events*', subheading: 'Custom packages · Flexible format',
    overview: ['This format works well for corporate off-sites, hen parties, school groups, community events and private celebrations. We close the studio to the public, guide the room throughout, and set the session up to match your group size and goals.'],
    facts: [['Duration', 'Custom'], ['Group size', 'Your group'], ['Format', 'Flexible']],
    includedTitle: 'Included in the session',
    included: ['Private studio hire for your event', 'Wheel throwing, hand building or a mixed format', 'All tools, clay, aprons and surfaces provided', 'Guidance from our instructors throughout', 'Finished pieces fired and ready for collection'],
    note: 'Need something more structured, more social or more advanced? Tell us about your group and we’ll build a proposal.',
    image: '2026/03/exp-group-events.webp',
    book: { type: 'enquiry', fromPrice: 7500 },
  },
  {
    slug: 'events/hand-building-workshop', title: 'Hand Building Workshop', parent: 'events',
    meta: 'A relaxed 3-hour hand-building pottery workshop. Beginners welcome, no wheel needed.',
    heading: 'Hand Building *Workshop*', subheading: 'Skill builder · Beginners welcome',
    overview: ['We guide you through the core hand-building methods and help you shape a project that suits your skill level. It’s a calm, tactile session that works well for people who prefer making by hand rather than using the wheel.'],
    facts: [['Duration', '3 hours'], ['Group size', 'Small groups'], ['Format', 'Beginners welcome']],
    includedTitle: 'Included in the session',
    included: ['Instruction in pinching, coiling and slab construction', 'All clay, tools and surface materials provided', 'Time for shaping, detailing and surface texture', 'Bisque and glaze firing for your finished work'],
    note: 'Want a more decorative focus? We can tailor the workshop toward sculptural forms or functional tableware.',
    image: '2026/04/hand-building-workshop.webp',
    book: { type: 'events', slugs: ['hand-building-workshop'] },
  },
  {
    slug: 'events/nerikomi-workshop', title: 'Nerikomi Workshop', parent: 'events',
    meta: 'Learn nerikomi coloured-clay marbling and make trinket dishes in a 3-hour workshop.',
    heading: 'Nerikomi *Workshop*', subheading: 'Coloured clay · Pattern focused',
    overview: ['You’ll learn how to create simple marble patterns, practise slicing techniques and form several trinket dishes using pre-stained clay bodies. The session gives you a beginner-friendly foundation in nerikomi while you make finished pieces to take home or have fired.'],
    facts: [['Duration', '3 hours'], ['Level', 'Beginner'], ['Format', 'Pattern focused']],
    includedTitle: 'Included in the session',
    included: ['Simple marble pattern techniques with coloured clay', 'Guidance on slicing and forming trinket dishes', 'All materials, tools and clay provided', 'Hands-on support from the instructor', 'Finished pieces to take home or have fired'],
    note: 'If you love colour, geometry and material experimentation, this is the most visually distinctive workshop we run.',
    image: '2026/03/exp-nerikomi.webp',
    book: { type: 'events', slugs: ['nerikomi-workshop'] },
  },
  {
    slug: 'events/advanced-throwing', title: 'Advanced Throwing Workshop', parent: 'events',
    meta: 'Advanced wheel throwing workshop with one-on-one coaching for experienced potters.',
    heading: 'Advanced Throwing *Workshop*', subheading: 'Specialist · Wheel experience required',
    overview: ['You will work on throwing with a focus on control, wall thickness, centring precision and advanced forms. The session includes demonstrations of advanced techniques, supported practice with real-time feedback, and time on the specific challenges you want to work on.'],
    facts: [['Duration', '1 session'], ['Level', 'Advanced'], ['Format', 'Wheel specialist']],
    includedTitle: 'Included in the session',
    included: ['Advanced throwing demonstrations', 'Clay, tools and studio materials', 'One-on-one technical coaching', 'Personalised feedback and guidance', 'Form exploration and troubleshooting'],
    note: 'Best for experienced wheel throwers who want to deepen their practice and take on new throwing challenges.',
    image: '2026/04/Advanced-throwing.webp',
    book: { type: 'events', slugs: ['advanced-throwing-workshop'] },
  },
  {
    slug: 'classes/drop-in-and-one-off', title: 'Drop-In & One-Off Classes', parent: 'classes',
    meta: 'Try pottery without a course: book a drop-in class, a private one-off class for one or two, or a couples date night.',
    heading: 'Drop-in & *one-off* classes', subheading: 'Come once · No course to sign up for',
    overview: [
      'Not ready for a six-week course? Come for a single session. Join a relaxed drop-in class with a small group, or book the studio just for you — on your own, with a friend, or as a date night for two.',
      'Choose the option that suits you on the right, then pick a date and time. Everything you need is provided, and your pieces are fired for you.',
    ],
    facts: [['Duration', '1½ – 2½ hours'], ['Group size', '1 – 3 people'], ['Format', 'Single session']],
    includedTitle: 'Included in every option',
    included: ['Guidance from an instructor throughout', 'Clay, tools and aprons', 'Glazing and firing of your finished pieces', 'Pickup when your pieces are ready'],
    note: 'Want to keep going after your first session? Our 6-week wheel throwing course is the next step.',
    image: '2026/04/drop-in.webp',
    book: { type: 'times', serviceSlugs: ['drop-in-class', 'private-class-for-one', 'private-class-for-two', 'couples-date-night'] },
  },
  {
    slug: 'events/bachelorette-party', title: 'Bachelorette Party', parent: 'events',
    meta: 'Celebrate the bride-to-be with a private hands-on pottery party in Winnipeg.',
    heading: 'Bachelorette *Party*', subheading: 'Private celebration · Hand building',
    overview: [
      'Celebrate the bride-to-be with something different: a private pottery party where your group makes mugs, bowls or keepsakes together. We close the studio for your party and guide everyone from the first pinch of clay to the finished piece.',
      'Tell us your date and group size and we’ll plan the session with you. Your pieces are glaze-fired and ready to collect in about two weeks.',
    ],
    facts: [['Duration', '2½ hours'], ['Group size', 'Your group'], ['Format', 'Private']],
    includedTitle: 'Included in the party',
    included: ['Private studio for your group', 'All clay, tools, aprons and glazes', 'An instructor for the whole party', 'Glaze firing of every finished piece', 'Food and drinks welcome'],
    note: 'Planning a themed party or a bigger group? Tell us what you have in mind and we’ll tailor the session.',
    image: '2026/03/exp-birthday-party.webp',
    book: { type: 'enquiry' },
  },
].map((p) => ({ ...p, instructorBio: TOLU_BIO, priceNote: PRICE_NOTE }));

/** Cards on the Classes and Events list pages. */
export const LIST_PAGES = {
  classes: {
    title: 'Pottery Classes in Winnipeg', meta: 'Weekly pottery classes for every level: 6-week wheel throwing, hand building, drop-in, kids, paint your own and private classes.',
    eyebrow: 'Potterybytolu studio', heading: 'Our *classes*',
    intro: 'Recurring weekly sessions for every skill level. From your very first time on the wheel to advanced throwing and glazing, there’s a class built for exactly where you are right now.',
    cards: [
      ['6 weeks', '6-Week Wheel Throwing', ['Wheel throwing', 'Beginner & intermediate'], 'classes/wheel-throwing'],
      ['All levels', 'Hand Building Class', ['No wheel needed', 'All levels'], 'classes/hand-building'],
      ['Walk-in', 'Drop-In Class', ['Mon & Fri afternoons', '1½ hours'], 'classes/drop-in'],
      ['Ages 7–14', 'Kids Pottery', ['Hand building', 'Saturdays'], 'classes/kids-pottery'],
      ['Paint', 'Paint Your Own Pottery', ['All ages', 'We glaze & fire'], 'classes/paint'],
      ['Private', 'Private & Couples Classes', ['Date night', '1–2 guests'], 'classes/private-class'],
      ['Self-guided', 'Open Studio Pass', ['4 weeks', 'Independent work'], 'classes/open-studio-pass'],
      ['Next step', 'Intermediate Wheel Throwing', ['6 weeks', 'Know the basics'], 'classes/wheel-throwing-intermediate'],
    ],
  },
  events: {
    title: 'Pottery Events & Workshops', meta: 'Pottery birthday parties, private group events and specialist workshops in Winnipeg.',
    eyebrow: 'Studio happenings', heading: 'Events & *workshops*',
    intro: 'Birthday parties, private group events and specialist workshops — one-time sessions that are easy to book and fun to share.',
    cards: [
      ['Celebration', 'Birthday Party', ['Hands-on', 'Weekends'], 'events/birthday-party'],
      ['Group session', 'Private Group Events', ['Custom packages', 'Flexible format'], 'events/private-group-events'],
      ['Celebration', 'Bachelorette Party', ['Private party', 'Your group'], 'events/bachelorette-party'],
      ['Skill builder', 'Hand Building Workshop', ['Beginners welcome', 'No wheel needed'], 'events/hand-building-workshop'],
      ['Coloured clay', 'Nerikomi Workshop', ['Pattern focused', '3 hours'], 'events/nerikomi-workshop'],
      ['Specialist', 'Advanced Throwing Workshop', ['Wheel experience required', 'Advanced techniques'], 'events/advanced-throwing'],
    ],
  },
};

/** Group pages: one card on the homepage opens one of these, where the customer picks the exact option. */
export const GROUP_PAGES = {
  'events/group-events': {
    title: 'Group Events', meta: 'Pottery parties for groups in Winnipeg: birthday parties, private group events and bachelorette parties.',
    eyebrow: 'Celebrate together', heading: 'Group *events*',
    intro: 'Bring your people to the studio. Choose the kind of celebration and we’ll take care of the clay, the teaching and the firing.',
    cards: [
      ['Celebration', 'Birthday Party', ['Saturdays & Sundays', 'Book online'], 'events/birthday-party'],
      ['Group session', 'Private Group Events', ['Teams, schools, friends', 'Custom packages'], 'events/private-group-events'],
      ['Celebration', 'Bachelorette Party', ['Private party', 'Your group'], 'events/bachelorette-party'],
    ],
  },
  'events/workshops': {
    title: 'Pottery Workshops', meta: 'One-time pottery workshops in Winnipeg: hand building, nerikomi coloured clay and advanced wheel throwing.',
    eyebrow: 'One session, one skill', heading: 'Pottery *workshops*',
    intro: 'Focused one-time sessions to learn something new — from relaxed hand building to colourful nerikomi and advanced throwing.',
    cards: [
      ['Skill builder', 'Hand Building Workshop', ['Beginners welcome', 'No wheel needed'], 'events/hand-building-workshop'],
      ['Coloured clay', 'Nerikomi Workshop', ['Pattern focused', 'Beginner friendly'], 'events/nerikomi-workshop'],
      ['Specialist', 'Advanced Throwing Workshop', ['Wheel experience needed', 'One-on-one coaching'], 'events/advanced-throwing'],
    ],
  },
};

/** Homepage "Our services": every service, grouped. Each card opens the page where the customer chooses and books. */
export const HOME_SERVICES = {
  eyebrow: 'What we offer',
  title: 'Everything you can *do* at the studio',
  intro: 'Learn on the wheel, make in your own time, or bring your people to celebrate. Choose what you’d like to do — you’ll pick the exact option and date on the next page.',
  groups: [
    { title: 'Learn pottery', text: 'Lessons with an instructor, from your first time on the wheel.', cards: [
      { label: '6 weeks', title: '6-Week Wheel Throwing', text: 'One evening a week for six weeks. Beginner and intermediate.', chips: ['Beginner', 'Intermediate'], href: '/classes/wheel-throwing', image: '2026/04/wheel-throwing.webp' },
      { label: 'No wheel needed', title: 'Hand Building Class', text: 'Pinch, coil and slab-build functional pieces.', chips: ['All levels'], href: '/classes/hand-building', image: '2026/03/exp-hand-building.webp' },
      { label: 'Come once', title: 'Drop-In & One-Off Classes', text: 'A single session — drop in, or book a private class for one, two or a date night.', chips: ['Drop-in', 'Private 1–2', 'Date night'], href: '/classes/drop-in-and-one-off', image: '2026/04/drop-in.webp' },
    ] },
    { title: 'Make at your own pace', text: 'Studio time, painting and classes for children.', cards: [
      { label: 'Studio rental', title: 'Open Studio', text: 'Wheel time on your own schedule. Mornings or evenings.', chips: ['Practice', 'Create', 'Access', 'Monthly pass'], href: '/open-studio', image: '2026/04/self-guided.webp' },
      { label: 'All ages', title: 'Paint Your Own Pottery', text: 'Choose a piece, paint it — we glaze and fire it for you.', chips: ['Relaxed', 'We fire it'], href: '/classes/paint', image: '2026/03/exp-paint-throwing.webp' },
      { label: 'Ages 7–14', title: 'Kids Pottery', text: 'Hands-on clay time for children, on Saturdays.', chips: ['Hand building', 'Saturdays'], href: '/classes/kids-pottery', image: '2026/03/exp-family-class.webp' },
    ] },
    { title: 'Celebrate & explore', text: 'Parties, private groups and one-time workshops.', cards: [
      { label: 'Groups', title: 'Group Events', text: 'Birthday parties, private group events and bachelorette parties.', chips: ['Birthday', 'Private group', 'Bachelorette'], href: '/events/group-events', image: '2026/04/birthday-pottery.webp' },
      { label: 'One session', title: 'Workshops', text: 'Hand building, nerikomi coloured clay and advanced throwing.', chips: ['Hand building', 'Nerikomi', 'Advanced'], href: '/events/workshops', image: '2026/03/exp-nerikomi.webp' },
      { label: 'Surface design', title: 'Glaze Research Lab', text: 'A cohort building a library of tested glaze recipes.', chips: ['Twice monthly', 'Sign-up list'], href: '/glaze-lab', image: '2025/08/glaze-research-1-1.webp', foot: 'Join the sign-up list' },
    ] },
  ],
};

export const SIMPLE_PAGES = {
  'open-studio': {
    title: 'Open Studio (Studio Rental)', meta: 'Rent wheel time at the studio: practice sessions, create-and-keep sessions with shelf storage, and open studio access days.',
    eyebrow: 'Studio access', heading: 'Open *Studio* (Studio Rental)',
    intro: 'Independent making time with two options: Practice, for studio-only work, and Create, if you want to take home what you make.',
    lines: {
      practice: { title: 'Studio rental | Open Studio *Practice*', text: 'Independent studio rental for potters who want dedicated wheel time to practise skills. This option is focused on learning and repetition. Pieces made during these sessions are not kept.',
        more: [
          'An independent studio rental for wheel practice and skill-building, not finished pieces. Enjoy dedicated access to a pottery wheel and studio tools while working at your own pace.',
          '2-hour session: book a single 2-hour rental with a wheel and studio tools for independent practice. Pieces made during this session are not kept.',
          '4-hour option (2 + 2): book 4 hours in total and use it as two separate 2-hour sessions — book the first, then schedule the second within the window shown on the card.',
          'If you’d like to make and keep your work, choose Open Studio Create instead.',
        ] },
      create: { title: 'Studio rental | Open Studio *Create*', text: 'Independent studio rental for potters who want to make and keep their work. Shelf space is included so pieces can dry properly between making and trimming sessions.',
        more: [
          'An independent studio rental for potters who want to make and keep their work, with shelf space included so pieces can dry and firm up properly between sessions.',
          '2-hour session: create on the wheel and keep what you make. Your pieces can stay on our shelves for up to 3 days to dry and firm up before the next stage.',
          '4-hour option (2 + 2): designed for making and trimming. Book your first 2-hour session to throw, then a second session to come back and trim (within the window shown on the card). After trimming, your pieces can stay on our shelves for another 3 days.',
          'Looking for wheel time focused on practice without keeping your work? Choose Open Studio Practice.',
        ] },
      access: { title: 'Open Studio *Access*', text: 'Daily studio access between 10 am and 2 pm for makers who want regular time on their own projects.',
        more: [
          'A flexible, self-guided studio access program: dedicated time to create, practise and develop your skills in a shared creative environment, with no step-by-step instruction.',
          'Bring your own clay, or buy 5 lb of clay from the studio as you need it. Pieces made during Open Studio Access are fired for an additional fee.',
        ] },
    },
    policy: {
      title: 'Open studio booking *policy*',
      lead: 'Rescheduling only, no refunds. Open studio bookings can be moved to a different date or time, subject to availability. Refunds are not offered.',
      items: [
        ['2-hour bookings', 'You can reschedule your session only if you haven’t used any part of it.'],
        ['4-hour bookings (2 + 2)', 'Your booking includes two linked 2-hour sessions. You can move both sessions only if the first one hasn’t been used. Once the first session is used, the booking is fixed and the second session can’t be rescheduled.'],
        ['How to reschedule', 'Email us with your name, your booking date(s) and your preferred new date(s) and time(s).'],
      ],
    },
  },
  'glaze-lab': {
    title: 'Glaze Research Lab', meta: 'A collaborative glaze chemistry research cohort in Winnipeg: testing, firing and documenting glaze recipes.',
    eyebrow: 'Studio research', heading: 'Glaze Research *Lab*',
    intro: 'A structured, collaborative ceramic research program focused on glaze chemistry, guided testing and shared analysis.',
    projectTitle: '20,000 Glaze Recipe *Research Project*',
    project: [
      'The 20,000 Glaze Recipe Research Project is a collaborative ceramic research initiative focused on developing a comprehensive database of glaze recipes. The project begins with selected base glazes. Different metallic oxides are then systematically added to the base recipes to explore how they influence glaze colour, texture and surface quality.',
      'Participants work together to weigh and mix glaze materials, prepare test batches and apply the glazes to ceramic test tiles. After firing, we examine and discuss the results, document our observations and identify successful recipes for the glaze database. The project offers practical experience in glaze preparation, material testing and understanding how ceramic materials interact with metallic oxides.',
    ],
    howTitle: 'How the cohort works',
    how: [
      'Participants meet twice a month on Sunday evenings.',
      'Each practical research session lasts about three hours.',
      'We begin by selecting and preparing base glaze recipes.',
      'Metallic oxides are added in measured amounts to create variations in colour and surface.',
      'Participants work together to weigh and mix the glaze materials.',
      'The glazes are applied to ceramic test tiles by dipping.',
      'Test tiles are labelled, documented and fired.',
      'After firing, we review and discuss the colours, textures and surface qualities.',
      'Recipes and results are photographed, recorded and added to the glaze research database.',
    ],
    focusTitle: 'Season focus: glaze exploration',
    focus: ['Base glaze formulation and testing', 'Systematic exploration of metallic oxide additions', 'Colour, texture and surface development', 'Collaborative testing, firing and documentation', 'Building a comprehensive glaze recipe library'],
    images: ['2025/08/glaze-research-1-1.webp', '2025/08/glaze-research-1-11.webp'],
  },
  'gift-cards': {
    title: 'Gift Cards', meta: 'Pottery experience gift cards for any class, workshop or open studio session. Delivered by email.',
    eyebrow: 'Pottery by Tolu studio', heading: 'Give the gift of *creativity*',
    intro: 'Experience gift cards for any class, workshop or open studio session — the perfect present for anyone curious about ceramics.',
    steps: [
      ['Choose an amount', 'Pick $50, $75, $100, $150 or $200 — or enter your own amount.'],
      ['We send it', 'A digital gift card is emailed straight away, or on a date you choose.'],
      ['Book a class', 'The recipient uses their code to book any class, workshop or open studio session.'],
    ],
    faq: [
      ['Do gift cards expire?', 'No. Gift cards bought from the studio do not expire.'],
      ['Can I use a gift card for more than one booking?', 'Yes. Any amount you don’t use stays on the card for your next booking.'],
      ['How will the recipient receive it?', 'By email, with a unique code — straight away or on the date you choose at checkout.'],
      ['What if the class costs more than my gift card?', 'Use the card at checkout and pay the difference by card.'],
      ['Can I get a refund on a gift card?', 'Gift cards are non-refundable and cannot be exchanged for cash.'],
    ],
  },
  about: {
    title: 'About Tolu', meta: 'The story of Tolu and Pottery by Tolu Studio in Winnipeg.',
    eyebrow: 'Pottery by Tolu Studio', heading: 'The story behind the *clay*',
    intro: 'From a borrowed wheel in a shared studio to a thriving creative space in Winnipeg — the story of Tolu, the clay, and the community that grew around both.',
    artistTitle: 'A teacher, a potter, a *researcher*',
    story: [
      'My name is Tolu, and I’ve been throwing clay since 2011. What started as a quiet curiosity — a single Saturday class at a community centre — became something I couldn’t put down.',
      'There’s a moment every potter knows: when the clay centres beneath your hands and the noise of everything else falls away. That moment changed my life. I’ve spent the years since trying to give that same feeling to as many people as possible.',
      'I trained formally in ceramic arts and have worked across studios in Canada, the UK and West Africa — each place teaching me something different about material, patience and process. I opened Pottery by Tolu Studio in Winnipeg with one simple goal: to make pottery feel welcoming, not intimidating.',
    ],
    principlesTitle: 'Clay has no rules — only *principles*',
    principles: [
      ['Patience', 'Pottery demands patience, and I teach students what it means to build with it.'],
      ['Community', 'A studio should feel like a home. I’ve built this space to be somewhere you look forward to coming back to — where beginners feel safe and experienced makers feel challenged.'],
    ],
    quote: 'I don’t just teach pottery, I teach students how to communicate with clay.',
    closingTitle: 'Ready to get your *hands dirty?*',
    closing: 'Whether you’ve never touched clay or you’re looking to deepen your practice, there’s a class, workshop or experience for you. Come say hello — the kettle’s always on.',
    images: ['2026/04/20240609_202438_0000.webp', '2022/01/me.webp'],
  },
  portfolio: {
    title: 'Portfolio', meta: 'Handcrafted ceramic pieces by Tolu — vases, crystalline glazes, braided pots and functional ware.',
    eyebrow: 'Our work', heading: '*Portfolio*', intro: 'A curated collection of handcrafted ceramic pieces — each shaped with intention, texture and timeless design.',
  },
  contact: {
    title: 'Contact', meta: 'Contact Pottery by Tolu Studio in Winnipeg about classes, private bookings, events and gift cards.',
    eyebrow: 'Booking & enquiries', heading: 'Get in *touch*',
    intro: 'Book a class, ask about a private experience or our studio services, or just say hello. We’ll get back to you within one business day.',
    formNote: 'For urgent bookings or same-week availability, mention it in your message and we’ll prioritise your enquiry.',
  },
  feedback: {
    title: 'Feedback', meta: 'Send anonymous feedback to Pottery by Tolu Studio.',
    eyebrow: 'Anonymous feedback', heading: 'Your *feedback*',
    intro: 'Do you have any feedback we can use to improve our service to you? This form is completely anonymous — we don’t collect names or email addresses here.',
  },
  'refund-policy': {
    title: 'Refund Policy', meta: 'Cancellation and refund policy for classes, workshops, private events and gift cards.',
    eyebrow: 'Pottery by Tolu studio', heading: 'Refund *policy*', intro: '',
    sections: [
      ['Class & workshop cancellations', [
        'We understand that plans may change. If you need to cancel your booking, a full refund is available only when you cancel at least 3 weeks before the class start date.',
        'Cancellations made less than 3 weeks before the class begins are non-refundable, as your spot has been reserved and materials and scheduling have already been prepared.',
        'We do not offer rescheduling, so please make sure you are available for your selected dates before booking.',
      ]],
      ['Private events', ['For private events and group bookings, a deposit is required to secure your date. Cancellations must be made at least 3 weeks in advance to be eligible for a refund of the deposit. Cancellations made after this period are non-refundable.']],
      ['Gift cards', ['Gift cards are non-refundable and cannot be exchanged for cash. They do not expire and can be used for any offering at Pottery by Tolu Studio.']],
    ],
  },
  privacy: {
    title: 'Privacy Policy', meta: 'How Pottery by Tolu Studio collects, uses and protects your personal information.',
    eyebrow: "Pottery by Tolu studio", heading: "Privacy *policy*", intro: '',
    sections: [
      [
        "What we collect",
        [
          "When you book a class, workshop, open studio session or gift card, we collect your name, email address, phone number and the details of your booking. If you send us a message through the contact or Glaze Research Lab forms, we keep what you write so we can reply. The feedback form is anonymous.",
          "We do not see or store your card number. Card payments are handled by Square, our payment provider; we only receive confirmation that the payment went through and the last details Square shares with merchants."
        ]
      ],
      [
        "How we use it",
        [
          "We use your information to manage your booking, take payment, send you confirmations, reminders and other messages about your booking, and answer your questions.",
          "We do not sell your information, and we do not use it for advertising. We only email you about news or offers if you have asked us to."
        ]
      ],
      [
        "Who we share it with",
        [
          "We share only what is needed with the services that help us run the studio: Square (payments), Cloudflare (website hosting and database), our email provider, and Google Calendar (our studio schedule). Some of these services store data outside Canada, where it is subject to the laws of that country."
        ]
      ],
      [
        "Cookies",
        [
          "This website does not use advertising or tracking cookies. A cookie is only set when studio staff sign in to manage the website."
        ]
      ],
      [
        "How long we keep it",
        [
          "We keep booking and payment records for as long as we need them to run the studio and to meet tax and accounting rules. Messages sent through our forms are deleted when they are no longer needed."
        ]
      ],
      [
        "Your choices",
        [
          "You can ask to see the information we hold about you, ask us to correct it, or ask us to delete it. Email tolu@potterybytolu.com and we will reply within 30 days. Some records must be kept by law, such as payment records.",
          "If you have a concern about how we handle your information, please contact us first. You may also contact the Office of the Privacy Commissioner of Canada."
        ]
      ],
      [
        "Changes to this policy",
        [
          "If we change this policy we will post the new version on this page with the date it was last updated."
        ]
      ]
    ],
  },
};
