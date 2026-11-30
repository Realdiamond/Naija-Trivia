// Text for the inner pages, using the exact wording of potterybytolu.com (read Nov 24 2026; obvious slips fixed — see docs/WORDING-CHANGES.md).
// Seeded into D1 (pages + page_sections) so the owner can edit it later in the admin.
// `m('path')` is resolved to a media id by build-seed.mjs.

const TOLU_BIO = [
  'Tolu is a ceramic artist and researcher who has been working with clay since 2011.',
  'Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.',
  'Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay.',
];
const PRICE_NOTE = 'Prices are shown before booking. GST is added at checkout.';

/** Detail pages for classes and events. `book` tells the page which live items to list. */
/** Detail pages for classes and events. `book` tells the page which live items to list. */
export const DETAIL_PAGES = [
  {
    "slug": "classes/wheel-throwing",
    "title": "6-Week Wheel Throwing Class",
    "parent": "classes",
    "meta": "Six-week wheel throwing classes for beginners and intermediate potters in Winnipeg. Small groups of up to 7.",
    "heading": "Wheel *Throwing*",
    "subheading": "",
    "overview": [
      "You will learn centering, opening, pulling, and shaping with structured weekly progress. Every class includes supported practice and practical feedback so you can build consistency.",
      "You will also receive 6 hours of open studio time for practice and trimming only."
    ],
    "facts": [
      [
        "Duration",
        "6 weeks"
      ],
      [
        "Group size",
        "7"
      ],
      [
        "Format",
        "Wheel focus"
      ]
    ],
    "includedTitle": "What’s included",
    "included": [
      "Step-by-step wheel instruction each week",
      "Clay, tools, and basic studio materials",
      "Hands-on coaching",
      "Guidance for trimming and finishing",
      "Firing of selected finished pieces"
    ],
    "note": "No previous experience required. This is the best starting point if you want strong fundamentals before moving to intermediate throwing.",
    "details": {
      "title": "Course Info",
      "summary": "6 Sessions · 2½ Hours",
      "paragraphs": [
        "This six-session course offers a thorough introduction to the fundamentals of wheel throwing. Designed for beginners and intermediate learners, it guides you through the complete process of shaping clay on the pottery wheel, from centering your first piece to creating and glazing your final forms. You’ll receive ample one-on-one instruction and personalized guidance throughout the course.",
        "Throughout the six structured sessions, you’ll learn essential techniques, including centering, pulling walls, shaping cylinders and bowls, trimming, and glazing.",
        "The course focuses on creating mugs, bowls, and other small forms, while providing opportunities to experiment with design elements and surface techniques.",
        "In addition to the scheduled classes, participants receive six extra hours of open studio time, divided into three separate two-hour sessions. These sessions provide additional opportunities to practise independently and strengthen the skills learned during class.",
        "The $350 course fee covers clay, glazing materials, six instructional sessions, and six additional hours of open studio time."
      ],
      "policyTitle": "Refund & Rescheduling Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    },
    "image": "2026/04/wheel-throwing.webp",
    "book": {
      "type": "cohorts",
      "kinds": [
        "six_week"
      ]
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout."
  },
  {
    "slug": "classes/wheel-throwing-intermediate",
    "title": "Intermediate Wheel Throwing",
    "parent": "classes",
    "meta": "Six-week intermediate wheel throwing class: repetition, proportion, trimming and finishing.",
    "heading": "Wheel Throwing *Intermediate*",
    "subheading": "",
    "overview": [
      "Sessions focus on repetition, proportion, and controlled shaping. You will work on form families, trimming quality, and surface finishing so your work becomes more reliable and intentional.",
      "You will also receive 6 hours of open studio time for practice and trimming only."
    ],
    "facts": [
      [
        "Duration",
        "6 weeks"
      ],
      [
        "Group size",
        "7"
      ],
      [
        "Format",
        "Wheel refinement"
      ]
    ],
    "includedTitle": "What’s included",
    "included": [
      "Targeted drills for consistency and wall control",
      "Instructor critique and technical feedback",
      "Form development across functional pieces",
      "Trimming and finishing guidance",
      "Firing of selected finished pieces"
    ],
    "note": "Best for students who already know the basics and want to build a stronger, more consistent wheel practice.",
    "details": {
      "title": "Course Info",
      "summary": "6 weeks · 2½ hours",
      "paragraphs": [
        "Our 6-Week Intermediate Pottery Class is designed for makers who already have experience and want to level up with focused guidance. Whether you are coming from a beginner course or you have been practicing on your own, this class helps you refine technique, build consistency, and work through the specific challenges holding your work back.",
        "Participants can bring their own projects or goals to improve, such as pulling taller cylinders, strengthening bowl forms, trimming cleanly, throwing sets, altering, fitting lids, attaching handles, or improving surface finishing. Each session includes targeted demos, skill drills, and individualized coaching, so you leave with stronger technique and better results. You will also receive feedback on form, function, and workflow, plus support with glazing and finishing choices that match your direction.",
        "By the end of six weeks, you will have improved control, cleaner forms, and a more confident process, along with finished pieces that reflect your personal goals."
      ],
      "policyTitle": "Refund & Rescheduling Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    },
    "image": "2025/09/20231119_204059-scaled-1.webp",
    "book": {
      "type": "cohorts",
      "levelLike": "Intermediate"
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout."
  },
  {
    "slug": "classes/hand-building",
    "title": "Hand Building Class",
    "parent": "classes",
    "meta": "Hand building pottery class in Winnipeg: pinching, coiling and slab construction. No wheel needed.",
    "heading": "Hand Building *Class*",
    "subheading": "",
    "overview": [
      "You will practice pinching, coiling, and slab construction with support on shaping, joining, and finishing. Each session balances technique demos with project time so you can make work you are proud to keep."
    ],
    "facts": [
      [
        "Duration",
        "2½ hours"
      ],
      [
        "Group size",
        "8 guests"
      ],
      [
        "Format",
        "Weekly class"
      ]
    ],
    "includedTitle": "What’s included",
    "included": [
      "Guided instruction in coil, slab, and pinch methods",
      "Clay, tools, and surface materials included",
      "Support for functional and sculptural outcomes",
      "Time for texture, detailing, and finishing",
      "Firing of selected finished pieces"
    ],
    "note": "This is a class page for the ongoing hand-building class, separate from the workshop format.",
    "image": "2026/03/exp-hand-building.webp",
    "book": {
      "type": "cohorts",
      "kinds": [
        "class"
      ]
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout.",
    "details": {
      "title": "Course Info",
      "summary": "4 Weeks · 2½ Hours",
      "paragraphs": [
        "The 4-Week Handbuilding Class is a guided pottery course focused on creating beautiful pieces without using the wheel. Over four weeks, you’ll learn core handbuilding techniques such as pinch, coil, and slab building, plus joining, refining, and surface decoration. Each week builds your skills step by step, so you can confidently make functional and decorative pieces like mugs, bowls, planters, trays, and sculptural forms.",
        "You’ll also explore texture, carving, and simple finishing methods, then choose glaze colors to bring your work to life. We handle the firing, and your finished pieces will be ready for pickup after the final glazing and firing cycle."
      ],
      "policyTitle": "Refund & Rescheduling Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    }
  },
  {
    "slug": "classes/drop-in",
    "title": "Drop-In Class",
    "parent": "classes",
    "meta": "A short guided pottery session: make one simple piece and paint it before you leave.",
    "heading": "Drop-In *Class*",
    "subheading": "",
    "overview": [
      "A short, guided studio session designed to give you a quick taste of pottery. You’ll make one simple piece during the session, then paint it right away before you leave. An instructor will be in the room to guide you and help as needed."
    ],
    "facts": [
      [
        "Duration",
        "1½ hours"
      ],
      [
        "When",
        "Weekday afternoons"
      ],
      [
        "Group size",
        "Flexible booking"
      ],
      [
        "Format",
        "Guided session"
      ]
    ],
    "includedTitle": "What’s included",
    "included": [
      "Guided access to wheel and hand-building stations",
      "Studio setup ready on arrival",
      "Support from instructors during session time",
      "Materials and tools for in-session work",
      "Simple booking pathway for quick attendance"
    ],
    "note": "For complete first-timers, we recommend starting with a beginner class first, then using drop-in sessions for extra practice.",
    "image": "2026/04/drop-in.webp",
    "book": {
      "type": "times",
      "serviceSlugs": [
        "drop-in-class"
      ]
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout.",
    "details": {
      "title": "Course Info",
      "summary": "1½ hours",
      "paragraphs": [
        "This is a recurring short pottery session designed for a quick, fun studio experience without committing to a multi-week course. Each class runs for 1½ hours and focuses on making one item from start to finish. You’ll create your piece during the session, then paint it at the end of class.",
        "You are also welcome to come with a simple project idea you would like to make, and we will guide you through it. If your idea is too complex to complete within the short session, we will help you choose a different project for that class, or point you to a more suitable class option.",
        "After the session, we handle the drying, glazing, and firing. Your finished piece will be ready for pickup in about 2 weeks."
      ],
      "policyTitle": "Refund & Rescheduling Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    }
  },
  {
    "slug": "classes/kids-pottery",
    "title": "Kids Pottery",
    "parent": "classes",
    "meta": "One-time hand-building pottery session for children aged 7–14 in Winnipeg.",
    "heading": "Kids drop-in *Class*",
    "subheading": "",
    "overview": [
      "Perfect for children ages 7–14, this one-time pottery session gives young makers the opportunity to explore the art of clay through a guided hand-building project. Kids will learn basic pottery techniques, create their own piece from start to finish, and enjoy a creative experience they can be proud of. No prior experience is needed, just bring your imagination!"
    ],
    "facts": [
      [
        "Duration",
        "2 hours"
      ],
      [
        "Ages",
        "7-14"
      ],
      [
        "Format",
        "Hand Building"
      ]
    ],
    "includedTitle": "What’s included",
    "included": [
      "Step-by-step instruction from experienced pottery teachers",
      "All clay, tools, and studio materials provided",
      "A fun pottery project designed for young makers",
      "Bisque and glaze firing for completed pieces",
      "A welcoming environment for creativity and family participation"
    ],
    "note": "Perfect for children and families who want to explore pottery together, learn new skills, and create lasting memories through clay.",
    "image": "2026/03/exp-family-class.webp",
    "book": {
      "type": "times",
      "serviceSlugs": [
        "kids-drop-in"
      ]
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout.",
    "details": {
      "title": "Course Info",
      "summary": "One-time session · 2 Hours",
      "paragraphs": [
        "Let your child explore their creativity with our fun, hands-on pottery class designed for children ages 7–14. In this one-time session, kids will create their own unique pottery piece using hand-building techniques, making it a fun and engaging way to learn, imagine, and express their creativity through clay.",
        "You can bring your child whenever it best fits your schedule during our available class hours.",
        "Please note: This class is a hand-building pottery session. If you’re interested in a pottery wheel (wheel throwing) experience for your child, please reach out to us through our Contact Us page. We’d be happy to help you arrange a wheel-throwing session."
      ],
      "policyTitle": "Refund & Rescheduling Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    }
  },
  {
    "slug": "classes/paint",
    "title": "Paint Your Own Pottery",
    "parent": "classes",
    "meta": "Paint your own pottery with friends, family or colleagues. We glaze and fire your pieces.",
    "heading": "Paint Your Own *Pottery*",
    "subheading": "",
    "overview": [
      "Enjoy a creative Paint Your Own Pottery experience with friends, family, or colleagues. This 1½-hour session is designed for all skill levels and takes up to 5 people per session. Choose from a selection of pottery pieces and personalize them using our range of colours, brushes, and painting techniques.",
      "Want a themed session or a specific pottery piece? Let us know, and we’ll do our best to accommodate your request.",
      "Once your pieces are complete, we’ll glaze and kiln-fire them, ready for collection in approximately two weeks.",
      "For groups of more than 5 people, please CONTACT US directly so we can help arrange a customized experience for your group."
    ],
    "facts": [
      [
        "Duration",
        "1½ hours"
      ],
      [
        "Group size",
        "Up to 5 people"
      ],
      [
        "Format",
        "All ages"
      ]
    ],
    "includedTitle": "What’s included",
    "included": [
      "Private studio hire for your event",
      "Choice of pottery piece and all painting materials",
      "Paints, brushes, aprons, and studio supplies provided",
      "Dedicated instructor for the full booking",
      "Glazing and kiln firing of every finished piece"
    ],
    "note": "Choose your pottery piece, get creative, and we’ll take care of the glazing and firing.",
    "image": "2026/03/exp-paint-throwing.webp",
    "book": {
      "type": "times",
      "serviceSlugs": [
        "paint-your-own-pottery"
      ]
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout.",
    "details": {
      "title": "Course Info",
      "summary": "1½ hours",
      "paragraphs": [
        "Paint Your Own Pottery is a relaxed 1½-hour studio session for all skill levels. Choose a pottery piece from our selection, then decorate it your way with our range of colours, brushes, and painting techniques. No experience is needed — we’ll show you how the colours work and help with ideas as you go.",
        "Come on your own or bring friends, family, or colleagues. Everything you need is provided: your pottery piece, paints, brushes, and aprons.",
        "When you’re finished, we’ll glaze and kiln-fire your pieces for you. They’ll be ready for collection in approximately two weeks.",
        "For groups of more than 5 people, please contact us at tolu@potterybytolu.com so we can arrange a customized experience for your group."
      ],
      "policyTitle": "Refund & Rescheduling Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    }
  },
  {
    "slug": "classes/private-class",
    "title": "Private & Couples Classes",
    "parent": "classes",
    "meta": "Private pottery classes for one or two people, including couples date night, in Winnipeg.",
    "heading": "Couples Class / One-Off *Class*",
    "subheading": "",
    "overview": [
      "Whether you come as a couple or two individuals, you’ll be guided step-by-step through the creative process—focusing on shaping, technique, and finishing.",
      "Each session is tailored to your pace, making it perfect for beginners or those looking to enjoy a relaxed, creative experience together.",
      "For more booking Contact Us"
    ],
    "facts": [
      [
        "Duration",
        "2½ Hours"
      ],
      [
        "Group size",
        "1–2 guests"
      ],
      [
        "Format",
        "Wheel Throwing / Hand-Building"
      ]
    ],
    "includedTitle": "What’s included",
    "included": [
      "Guided instruction from a professional ceramic artist",
      "Hands-on wheel throwing or hand-building experience",
      "Clay, tools, and studio materials provided",
      "Trimming and finishing guidance",
      "Firing of selected finished pieces",
      "A relaxed, private studio environment"
    ],
    "note": "Perfect for date nights, friends, or anyone looking to enjoy a creative pottery experience together in a private setting.",
    "image": "2026/03/exp-private-class.webp",
    "book": {
      "type": "times",
      "serviceSlugs": [
        "couples-date-night",
        "private-class-for-two",
        "private-class-for-one"
      ]
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout.",
    "details": {
      "title": "Course Info",
      "summary": "Couples Date Night · 2½ hours",
      "paragraphs": [
        "This private pottery wheel session is a 2 hr 30 min introduction, or refresher, designed for beginners. It is perfect for couples, friends, or anyone who wants a focused, hands-on experience. With one-on-one guidance, you’ll learn the essentials of wheel throwing, including centering, shaping, and forming your pieces. By the end of the class, you’ll make simple forms such as bowls or mugs, then paint them before you leave. We will glaze and fire everything for you, and your finished pieces will be ready for pickup in about 2 weeks."
      ],
      "policyTitle": "Refund & Rescheduling Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    }
  },
  {
    "slug": "classes/open-studio-pass",
    "title": "Open Studio Pass",
    "parent": "classes",
    "meta": "A 4-week open studio pass for independent practice in a supported studio.",
    "heading": "Open Studio *Pass*",
    "subheading": "",
    "overview": [
      "This class is centered on independent practice. You choose your project pace while working in a supported studio environment with access to core tools, stations, and occasional technical check-ins."
    ],
    "facts": [
      [
        "Duration",
        "2½ hours"
      ],
      [
        "Focus",
        "Your Work"
      ],
      [
        "Format",
        "Independent work"
      ]
    ],
    "includedTitle": "What’s included",
    "included": [
      "Open studio access during scheduled blocks",
      "Use of shared studio tools and workstations",
      "A calm environment for focused making time",
      "Light support for practical questions",
      "A strong bridge between classes and independent practice"
    ],
    "note": "Ideal if you already know core techniques and want steady progress through consistent studio time.",
    "details": {
      "title": "Course Info",
      "summary": "4 Weeks · 2½ Hours",
      "paragraphs": [
        "The Open Studio Pass is a 4-week, monthly studio access program for makers who want consistent time to work on their own projects. You will have scheduled access to the studio space, tools, and equipment, and you will be working at the same time as a group of other makers. It creates a fun, motivating environment where you can focus on your work while sharing the space with people of like mind.",
        "This is a self-guided format with no step-by-step instruction, so it suits those who are comfortable working independently and want time to practice, build, and improve at their own pace.",
        "Pieces made during Open Studio will be bisque fired and prepared for pickup. If you would like to glaze your work, you can use our glaze firing service for an additional fee"
      ],
      "policyTitle": "Refund & Rescheduling Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    },
    "image": "2026/04/self-guided.webp",
    "book": {
      "type": "times",
      "serviceSlugs": [
        "open-studio-pass"
      ]
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout."
  },
  {
    "slug": "events/birthday-party",
    "title": "Birthday Party Pottery",
    "parent": "events",
    "meta": "Celebrate your birthday with a hands-on pottery party in Winnipeg. Saturday and Sunday sessions.",
    "heading": "Birthday *Party*",
    "subheading": "",
    "overview": [
      "Celebrate your day with a creative pottery experience! This 2-hour 30-minute private class is designed for adults and works best for groups of 2–6 friends. Together, you’ll hand-build mugs, bowls, dip and fry bowls using different hand-building techniques.",
      "Want a special group project? Let us know, and we’ll guide you through in achieving it.",
      "Your pieces will be bisque and glaze-fired, ready for pickup in about two weeks.",
      "For group bookings of more than 10 people, please CONTACT US directly so we can help arrange a customized experience for your group."
    ],
    "facts": [
      [
        "Duration",
        "2½ hours"
      ],
      [
        "Group size",
        "Up to 12"
      ],
      [
        "Format",
        "All ages"
      ]
    ],
    "includedTitle": "Included in the session",
    "included": [
      "Private studio hire for your event",
      "All clay, tools, aprons, and glaze materials",
      "Dedicated instructor for the full booking",
      "Bisque and glaze firing of every finished piece",
      "Food and drinks welcome, including BYO cake"
    ],
    "note": "If you want a custom layout, additional guests, or a themed celebration, we can tailor the session before you book.",
    "image": "2026/04/birthday-pottery.webp",
    "book": {
      "type": "events",
      "family": "birthday"
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout.",
    "details": {
      "title": "Course Info",
      "summary": "2½ hours",
      "paragraphs": [
        "Celebrate your birthday with a fun, hands-on pottery experience in the studio. This is a relaxed, social session where you and your guests can make something with clay, enjoy good conversation, and leave with a memorable piece you created yourself. You can book it for your own birthday, or as a surprise for a friend, partner, or loved one.",
        "Birthday pottery sessions work best for groups of up to 12 people on average, so everyone has space to create and gets the support they need. We will guide the group through the activity, help with ideas, and make sure everyone finishes a piece they are proud of. After the session, we handle the drying, glazing, and firing, and you will be able to pick up the finished pieces later.",
        "If you would like to host a group larger than 10, please reach out to us at tolu@potterybytolu.com so we can discuss options."
      ],
      "policyTitle": "Booking Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    }
  },
  {
    "slug": "events/private-group-events",
    "title": "Private Group Events",
    "parent": "events",
    "meta": "Private pottery events for corporate teams, hen parties, schools and community groups.",
    "heading": "Private Group *Events*",
    "subheading": "",
    "overview": [
      "This format works well for corporate off-sites, hen parties, school groups, community events, and private celebrations. We close the studio to the public, guide the room throughout, and set the session up to match your group size and goals."
    ],
    "facts": [
      [
        "Duration",
        "Flexible"
      ],
      [
        "Group size",
        "8+ guests"
      ],
      [
        "Format",
        "Custom package"
      ]
    ],
    "includedTitle": "Included in the session",
    "included": [
      "Private studio hire for your event",
      "Wheel throwing, hand building, or a mixed format",
      "All tools, clay, aprons, and surfaces provided",
      "Guidance from our instructors throughout",
      "Finished pieces fired and ready for collection"
    ],
    "note": "Need something more structured, more social, or more advanced? We can build a proposal around your exact group brief.",
    "image": "2026/03/exp-group-events.webp",
    "book": {
      "type": "enquiry",
      "fromPrice": 7500
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout.",
    "details": {
      "title": "Course Info",
      "summary": "2½ Hours",
      "paragraphs": [
        "Private Group Events are a fun, creative studio experience designed for larger groups who want to celebrate, connect, and make something with clay together. Whether it is a team outing, social club, family gathering, or special celebration, your group will enjoy a relaxed session with guided instruction, plenty of hands-on time, and a supportive studio atmosphere.",
        "You can choose a preferred day and we will help you plan the best format for your group size and goals. To book your Private Group Event and select your date, please reach out to us at tolu@potterybytolu.com"
      ],
      "policyTitle": "Booking Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    }
  },
  {
    "slug": "events/hand-building-workshop",
    "title": "Hand Building Workshop",
    "parent": "events",
    "meta": "A relaxed 3-hour hand-building pottery workshop. Beginners welcome, no wheel needed.",
    "heading": "Hand Building *Workshop*",
    "subheading": "",
    "overview": [
      "We guide you through the core hand-building methods and help you shape a project that suits your skill level. It is a calm, tactile session that works well for people who prefer making by hand rather than using the wheel."
    ],
    "facts": [
      [
        "Duration",
        "3 hours"
      ],
      [
        "Group size",
        "Small groups"
      ],
      [
        "Format",
        "Beginners welcome"
      ]
    ],
    "includedTitle": "Included in the session",
    "included": [
      "Instruction in pinching, coiling, and slab construction",
      "All clay, tools, and surface materials provided",
      "Time for shaping, detailing, and surface texture",
      "Bisque and glaze firing for your finished work",
      "Perfect for groups that want a relaxed pace"
    ],
    "note": "If your group wants a more decorative focus, we can tailor the workshop toward sculptural forms or functional tableware.",
    "image": "2026/04/hand-building-workshop.webp",
    "book": {
      "type": "events",
      "slugs": [
        "hand-building-workshop"
      ]
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout.",
    "details": {
      "title": "Course Info",
      "summary": "3 Hours",
      "paragraphs": [
        "This one-off Handbuilding Workshop is a 3-hour creative session where you’ll shape a piece by hand, then paint it in your own style before you leave. We will glaze and fire your work for a finished, food-safe result, and your piece will be ready for pickup in about 2 weeks."
      ],
      "policyTitle": "Booking Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    }
  },
  {
    "slug": "events/nerikomi-workshop",
    "title": "Nerikomi Workshop",
    "parent": "events",
    "meta": "Learn nerikomi coloured-clay marbling and make trinket dishes in a 3-hour workshop.",
    "heading": "Nerikomi *Workshop*",
    "subheading": "",
    "overview": [
      "You’ll learn how to create simple marble patterns, practice slicing techniques, and form multiple trinket dishes using pre-stained clay bodies. The session is designed to provide a beginner-friendly foundation in nerikomi techniques while helping you create finished pieces to take home or have fired."
    ],
    "facts": [
      [
        "Duration",
        "3 hours"
      ],
      [
        "Level",
        "Beginner"
      ],
      [
        "Format",
        "Pattern focused"
      ]
    ],
    "includedTitle": "Included in the session",
    "included": [
      "Learn simple marble pattern techniques with colored clay",
      "Guidance on slicing and forming trinket dishes",
      "All materials, tools, and clay provided",
      "Hands-on support from the instructor",
      "Finished pieces to take home or have fired"
    ],
    "note": "If you love colour, geometry, and material experimentation, this is the most visually distinctive workshop in the set.",
    "image": "2026/03/exp-nerikomi.webp",
    "book": {
      "type": "events",
      "slugs": [
        "nerikomi-workshop"
      ]
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout.",
    "details": {
      "title": "Course Info",
      "summary": "3 Hours",
      "paragraphs": [
        "The Nerikomi Workshop is a 3-hour pottery session where you’ll create beautiful marbled patterns using pre-stained clay bodies. During the workshop, you’ll learn how to combine colored clay, create simple marble effects, practice slicing techniques, and form multiple trinket dishes with guided support throughout the session.",
        "This beginner-friendly workshop is designed to give you a foundation in nerikomi-inspired pottery while helping you create finished pieces that can be taken home or fired.",
        "After the session, we take care of the drying and firing process. Your pieces will be bisque fired, glazed, and fired again, then made available for pickup at a later date."
      ],
      "policyTitle": "Booking Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    }
  },
  {
    "slug": "events/advanced-throwing",
    "title": "Advanced Throwing Workshop",
    "parent": "events",
    "meta": "Advanced wheel throwing workshop with one-on-one coaching for experienced potters.",
    "heading": "Advanced Throwing *Workshop*",
    "subheading": "",
    "overview": [
      "You will work on throwing with a focus on control, wall thickness, centering precision, and advanced forms. This session includes demonstration of advanced techniques, supported practice with real-time feedback, and exploration of specific challenges you want to address."
    ],
    "facts": [
      [
        "Duration",
        "1 session"
      ],
      [
        "Level",
        "Advanced techniques"
      ],
      [
        "Format",
        "Wheel specialist"
      ]
    ],
    "includedTitle": "Included in the session",
    "included": [
      "Advanced throwing demonstrations",
      "Clay, tools, and studio materials",
      "One-on-one technical coaching",
      "Personalized feedback and guidance",
      "Form exploration and troubleshooting"
    ],
    "note": "Best for experienced wheel throwers who want to deepen their practice, refine control, and explore new throwing challenges in a focused workshop setting.",
    "image": "2026/04/Advanced-throwing.webp",
    "book": {
      "type": "events",
      "slugs": [
        "advanced-throwing-workshop"
      ]
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout.",
    "details": {
      "title": "Course Info",
      "paragraphs": [
        "The Advanced Throwing Workshop is a one-off session designed to help you level up on the wheel and confidently throw larger pieces. You’ll learn practical techniques for scaling up, including wedging and managing more clay, strengthening your centering, pulling even walls, and shaping taller or wider forms with better control. You’ll also get tips on preventing common issues like wobbling, uneven thickness, and collapse. With guided instruction throughout, you’ll leave with a clear process you can repeat and the confidence to make bigger, stronger pieces on your own."
      ],
      "policyTitle": "Booking Policy",
      "policy": [
        "We are happy to provide a full refund when cancellation is made at least 3 weeks before the class start date. Unfortunately, we are unable to offer refunds for cancellations made less than 3 weeks before the class begins.",
        "Please note that we do not offer class rescheduling, so please ensure you are available for the scheduled dates"
      ]
    }
  },
  {
    "slug": "classes/drop-in-and-one-off",
    "title": "Drop-In & One-Off Classes",
    "parent": "classes",
    "meta": "Try pottery without a course: book a drop-in class, a private one-off class for one or two, or a couples date night.",
    "heading": "Drop-in & *one-off* classes",
    "subheading": "Come once · No course to sign up for",
    "overview": [
      "Not ready for a six-week course? Come for a single session. Join a relaxed drop-in class with a small group, or book the studio just for you — on your own, with a friend, or as a date night for two.",
      "Choose the option that suits you on the right, then pick a date and time. Everything you need is provided, and your pieces are fired for you."
    ],
    "facts": [
      [
        "Duration",
        "1½ – 2½ hours"
      ],
      [
        "Group size",
        "1 – 3 people"
      ],
      [
        "Format",
        "Single session"
      ]
    ],
    "includedTitle": "Included in every option",
    "included": [
      "Guidance from an instructor throughout",
      "Clay, tools and aprons",
      "Glazing and firing of your finished pieces",
      "Pickup when your pieces are ready"
    ],
    "note": "Want to keep going after your first session? Our 6-week wheel throwing course is the next step.",
    "image": "2026/04/drop-in.webp",
    "book": {
      "type": "times",
      "serviceSlugs": [
        "drop-in-class",
        "private-class-for-one",
        "private-class-for-two",
        "couples-date-night"
      ]
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout."
  },
  {
    "slug": "events/bachelorette-party",
    "title": "Bachelorette Party",
    "parent": "events",
    "meta": "Celebrate the bride-to-be with a private hands-on pottery party in Winnipeg.",
    "heading": "Bachelorette *Party*",
    "subheading": "Private celebration · Hand building",
    "overview": [
      "Celebrate the bride-to-be with something different: a private pottery party where your group makes mugs, bowls or keepsakes together. We close the studio for your party and guide everyone from the first pinch of clay to the finished piece.",
      "Tell us your date and group size and we’ll plan the session with you. Your pieces are glaze-fired and ready to collect in about two weeks."
    ],
    "facts": [
      [
        "Duration",
        "2½ hours"
      ],
      [
        "Group size",
        "Your group"
      ],
      [
        "Format",
        "Private"
      ]
    ],
    "includedTitle": "Included in the party",
    "included": [
      "Private studio for your group",
      "All clay, tools, aprons and glazes",
      "An instructor for the whole party",
      "Glaze firing of every finished piece",
      "Food and drinks welcome"
    ],
    "note": "Planning a themed party or a bigger group? Tell us what you have in mind and we’ll tailor the session.",
    "image": "2026/03/exp-birthday-party.webp",
    "book": {
      "type": "enquiry"
    },
    "instructorBio": [
      "Tolu is a ceramic artist and researcher who has been working with clay since 2011.",
      "Formally trained in ceramic arts, Tolu has worked across studios in Canada and West Africa, gaining a deep appreciation for material, patience, and process in each environment.",
      "Today, he continues to teach and guide students not just in technique, but in learning how to communicate with clay."
    ],
    "priceNote": "Prices are shown before booking. GST is added at checkout."
  }
];

/** Cards on the Classes and Events list pages. */
export const LIST_PAGES = {
  "classes": {
    "title": "Pottery Classes in Winnipeg",
    "meta": "Weekly pottery classes for every level: 6-week wheel throwing, hand building, drop-in, kids, paint your own and private classes.",
    "eyebrow": "PotterybyTolu Studio",
    "heading": "Our *Classes*",
    "intro": "Recurring weekly sessions for every skill level. From your very first time on the wheel to advanced throwing and glazing, there’s a class built for exactly where you are right now.",
    "cards": [
      [
        "6 weeks",
        "Pottery Class",
        [
          "Wheel throwing",
          "Beginner/Intermediate friendly"
        ],
        "classes/wheel-throwing"
      ],
      [
        "All Levels · Hand Building",
        "Hand Building Class",
        [
          "No wheel needed",
          "All levels"
        ],
        "classes/hand-building"
      ],
      [
        "Walk-In · Flexible",
        "Drop-In Class",
        [
          "Weekday afternoons",
          "1½ hours"
        ],
        "classes/drop-in"
      ],
      [
        "KIDS POTTERY • BEGINNERS WELCOME",
        "Kids Drop-In Class",
        [
          "Safe & Supportive",
          "Hand building"
        ],
        "classes/kids-pottery"
      ],
      [
        "Paint",
        "Paint Your Own Pottery",
        [
          "All ages",
          "We glaze & fire"
        ],
        "classes/paint"
      ],
      [
        "PRIVATE EXPERIENCE",
        "Couples Class / One-Off Class",
        [
          "Couples Class",
          "Private Class for Two"
        ],
        "classes/private-class"
      ],
      [
        "Independent · Self Guided",
        "Open Studio Pass",
        [
          "4 Weeks",
          "Flexible blocks"
        ],
        "classes/open-studio-pass"
      ],
      [
        "Intermediate · 6 Weeks",
        "Pottery Class — Intermediate",
        [
          "Wheel throwing",
          "Some experience"
        ],
        "classes/wheel-throwing-intermediate"
      ]
    ]
  },
  "events": {
    "title": "Pottery Events & Workshops",
    "meta": "Pottery birthday parties, private group events and specialist workshops in Winnipeg.",
    "eyebrow": "Studio Happenings",
    "heading": "Events & *Workshops*",
    "intro": "Explore our calendar of one-time classes, special workshops with guest artists, and unique studio events. There’s always something new to discover.",
    "cards": [
      [
        "Celebration",
        "Birthday Party",
        [
          "Up to 16 guests",
          "Hands-on"
        ],
        "events/birthday-party"
      ],
      [
        "Group Session",
        "Private Group Events",
        [
          "Custom packages",
          "Flexible format"
        ],
        "events/private-group-events"
      ],
      [
        "Celebration",
        "Bachelorette Party",
        [
          "Private party",
          "Your group"
        ],
        "events/bachelorette-party"
      ],
      [
        "Skill Builder",
        "Hand Building Workshop",
        [
          "Beginners welcome",
          "No wheel needed"
        ],
        "events/hand-building-workshop"
      ],
      [
        "Specialist",
        "Nerikomi Workshop",
        [
          "Pattern making",
          "Beginner friendly"
        ],
        "events/nerikomi-workshop"
      ],
      [
        "Specialist",
        "Advanced Throwing Workshop",
        [
          "Wheel experience Required",
          "Advanced techniques"
        ],
        "events/advanced-throwing"
      ]
    ]
  }
};

/** Group pages: one card on the homepage opens one of these, where the customer picks the exact option. */
export const GROUP_PAGES = {
  "events/group-events": {
    "title": "Group Events",
    "meta": "Pottery parties for groups in Winnipeg: birthday parties, private group events and bachelorette parties.",
    "eyebrow": "Celebrate together",
    "heading": "Group *events*",
    "intro": "Bring your people to the studio. Choose the kind of celebration and we’ll take care of the clay, the teaching and the firing.",
    "cards": [
      [
        "Celebration",
        "Birthday Party",
        [
          "Up to 16 guests",
          "Hands-on"
        ],
        "events/birthday-party"
      ],
      [
        "Group Session",
        "Private Group Events",
        [
          "Custom packages",
          "Flexible format"
        ],
        "events/private-group-events"
      ],
      [
        "Celebration",
        "Bachelorette Party",
        [
          "Private party",
          "Your group"
        ],
        "events/bachelorette-party"
      ]
    ]
  },
  "events/workshops": {
    "title": "Pottery Workshops",
    "meta": "One-time pottery workshops in Winnipeg: hand building, nerikomi coloured clay and advanced wheel throwing.",
    "eyebrow": "One session, one skill",
    "heading": "Pottery *workshops*",
    "intro": "Focused one-time sessions to learn something new — from relaxed hand building to colourful nerikomi and advanced throwing.",
    "cards": [
      [
        "Skill Builder",
        "Hand Building Workshop",
        [
          "Beginners welcome",
          "No wheel needed"
        ],
        "events/hand-building-workshop"
      ],
      [
        "Specialist",
        "Nerikomi Workshop",
        [
          "Pattern making",
          "Beginner friendly"
        ],
        "events/nerikomi-workshop"
      ],
      [
        "Specialist",
        "Advanced Throwing Workshop",
        [
          "Wheel experience Required",
          "Advanced techniques"
        ],
        "events/advanced-throwing"
      ]
    ]
  }
};

/** Homepage "Our services": first section without heading, Open Studio on its own, then celebrations. */
export const HOME_SERVICES = {
  "eyebrow": "",
  "title": "Our *services*",
  "intro": "Choose what you’d like to do — you’ll pick the exact option and date on the next page.",
  "groups": [
    {
      "title": "",
      "text": "",
      "cards": [
        {
          "title": "6-Week Wheel Throwing",
          "text": "One evening a week for six weeks. Beginner and intermediate.",
          "chips": [
            "Beginner",
            "Intermediate"
          ],
          "href": "/classes/wheel-throwing",
          "image": "2026/04/wheel-throwing.webp"
        },
        {
          "title": "Hand Building Class",
          "text": "Pinch, coil and slab-build functional pieces.",
          "chips": [
            "All levels"
          ],
          "href": "/classes/hand-building",
          "image": "2026/03/exp-hand-building.webp"
        },
        {
          "title": "Drop-In & One-Off Classes",
          "text": "A single session — drop in, or book a private class for one, two or a date night.",
          "chips": [
            "Drop-in",
            "Private 1–2",
            "Date night"
          ],
          "href": "/classes/drop-in-and-one-off",
          "image": "2026/04/drop-in.webp"
        },
        {
          "title": "Paint Your Own Pottery",
          "text": "Choose a piece, paint it — we glaze and fire it for you.",
          "chips": [
            "Relaxed",
            "We fire it"
          ],
          "href": "/classes/paint",
          "image": "2026/03/exp-paint-throwing.webp"
        },
        {
          "title": "Kids Pottery",
          "text": "Hands-on clay time for children, on Saturdays.",
          "chips": [
            "Hand building",
            "Saturdays"
          ],
          "href": "/classes/kids-pottery",
          "image": "2026/03/exp-family-class.webp"
        }
      ]
    },
    {
      "title": "Make at your own pace",
      "text": "Book wheel time and work on your own projects.",
      "cards": [
        {
          "title": "Open Studio",
          "text": "Wheel time on your own schedule. Mornings or evenings.",
          "chips": [
            "Practice",
            "Create",
            "Access",
            "Monthly pass"
          ],
          "href": "/open-studio",
          "image": "2026/04/self-guided.webp"
        }
      ]
    },
    {
      "title": "Celebrate & explore",
      "text": "Parties, private groups and one-time workshops.",
      "cards": [
        {
          "title": "Group Events",
          "text": "Birthday parties, private group events and bachelorette parties.",
          "chips": [
            "Birthday",
            "Private group",
            "Bachelorette"
          ],
          "href": "/events/group-events",
          "image": "2026/04/birthday-pottery.webp"
        },
        {
          "title": "Workshops",
          "text": "Hand building, nerikomi coloured clay and advanced throwing.",
          "chips": [
            "Hand building",
            "Nerikomi",
            "Advanced"
          ],
          "href": "/events/workshops",
          "image": "2026/03/exp-nerikomi.webp"
        },
        {
          "title": "Glaze Research Lab",
          "text": "A cohort building a library of tested glaze recipes.",
          "chips": [
            "Twice monthly",
            "Sign-up list"
          ],
          "href": "/glaze-lab",
          "image": "2025/08/glaze-research-1-1.webp",
          "foot": "Join the sign-up list"
        }
      ]
    }
  ]
};

/** Homepage wording taken from the live site (hero and gift card section). */
export const HOME_WORDS = {
  "hero": {
    "eyebrow": "Est. 2019 — Ceramic Arts Studio",
    "title": "Where Creativity Meets *Skilled Guidance*",
    "lead": "A trusted ceramics studio offering hands-on classes, workshops, and studio access designed to support your journey from beginner to advanced maker."
  },
  "gift": {
    "title": "Give the Gift of *Creativity*",
    "body": "Share the magic of making pottery. Our experience gift cards can be used for any class, workshop, or open session — the perfect present for anyone curious about ceramics."
  }
};

export const SIMPLE_PAGES = {
  "open-studio": {
    "title": "Open Studio (Studio Rental)",
    "meta": "Rent wheel time at the studio: practice sessions, create-and-keep sessions with shelf storage, and open studio access days.",
    "eyebrow": "Studio Access",
    "heading": "Open *Studio* (Studio Rental)",
    "intro": "Independent making time with two options: Open Studio (No Keep) for studio-only work, and Open Studio (Keep) if you want to take home what you make.",
    "lines": {
      "practice": {
        "title": "Studio Rental | Open Studio *Practice*",
        "text": "Independent studio rental designed for potters who want dedicated wheel time to practice skills. This option is focused on learning and repetition. Pieces made during these sessions are not kept.",
        "more": [
          "This is an independent studio rental option designed for wheel practice and skill-building, not finished pieces. Enjoy dedicated access to a pottery wheel and studio tools while working at your own pace.",
          "Choose either:",
          "2-Hour Session: Book a single 2-hour studio rental session with access to a pottery wheel and studio tools for independent practice. Pieces made during this session are not kept.",
          "4-Hour Option (2 + 2): Book 4 hours total and use it as two separate 2-hour studio rental sessions. You will book your first 2-hour session, then schedule your second 2-hour session within 9 days of the first.",
          "If you would like to make and keep your work, consider our Studio Rental: Open Studio Create option."
        ]
      },
      "create": {
        "title": "Studio Rental | Open Studio *Create* (3 days Shelf Storage Included)",
        "text": "Independent studio rental designed for potters who want to make and keep their work. Shelf space is included so pieces can dry properly between making and trimming sessions.",
        "more": [
          "This is an independent studio rental option designed for potters who want to make and keep their work. Enjoy dedicated access to a pottery wheel and studio tools, with shelf space included so your pieces can dry and firm up properly between sessions.",
          "Choose either:",
          "2-Hour Session: Book a single 2-hour studio rental session to create on the wheel and keep what you make. Your pieces may remain on our shelves for up to 3 days to allow them to dry and firm up before the next stage.",
          "4 -Hour Option (2 + 2): Book 4 hours total and use it as two separate 2-hour studio rental sessions. This option is designed for making and trimming. You will book your first 2-hour session to throw your pieces, then schedule your second 2-hour session within 7 days to return and trim them. After your trimming session, your pieces may remain on our shelves for an additional 3 days to continue drying and firming up before the next steps.",
          "If you are looking for wheel time focused on practice and skill-building without keeping finished work, consider our Studio Rental: Open Studio Practice option."
        ]
      },
      "access": {
        "title": "Open Studio *Access* (4 Hours daily)",
        "text": "Open Studio Access is a flexible studio access program for makers who want regular time to work on their own pottery projects. You will have daily access to the studio between 10:00 AM and 2:00 PM, giving you dedicated time to create, practice, and develop your skills in a shared creative environment.",
        "more": [
          "This is a self-guided format with no step-by-step instruction, making it ideal for those who are comfortable working independently and want the freedom to work at their own pace. Participants may bring their own clay or purchase 5 pounds of clay from the studio as needed.",
          "Pieces made during Open Studio Access will be fired at additional fee."
        ]
      }
    },
    "policy": {
      "title": "Open Studio Booking *Policy*",
      "lead": "Rescheduling only, no refunds. Open Studio bookings can be moved to a different date or time, subject to availability. Refunds are not offered.",
      "items": [
        [
          "2-hour bookings",
          "You may reschedule your session only if you have not used any part of it. To reschedule, email tolu@potterybytolu.com"
        ],
        [
          "4-hour bookings (2 + 2 sessions)",
          "Your 4-hour booking includes two linked 2-hour sessions. You may reschedule both sessions only if the first session has not been used at all. Once the first session is used, the full 4-hour booking becomes fixed and the second session cannot be rescheduled. If you have not used either session, email tolu@potterybytolu.com to move both sessions to new dates, subject to availability."
        ],
        [
          "How to reschedule",
          "Email tolu@potterybytolu.com with your name, booking date(s), and your preferred new date(s) and time(s)."
        ]
      ]
    }
  },
  "glaze-lab": {
    "title": "Glaze Research Lab",
    "meta": "A collaborative glaze chemistry research cohort in Winnipeg: testing, firing and documenting glaze recipes.",
    "eyebrow": "Studio Research",
    "heading": "Glaze Research *Lab*",
    "intro": "A structured, collaborative ceramic research program focused on glaze chemistry, guided testing, and shared analysis.",
    "projectTitle": "20,000 Glaze Recipe *Research Project*",
    "project": [
      "The 20,000 Glaze Recipe Research Project is a collaborative ceramic research initiative focused on developing a comprehensive database of glaze recipes.",
      "The project will begin with selected base glazes. Different metallic oxides will then be systematically added to the base recipes to explore how they influence glaze colour, texture and surface quality.",
      "Participants will work together to weigh and mix glaze materials, prepare test batches, and apply the glazes to ceramic test tiles. After firing, we will examine and discuss the results, document our observations, and identify successful recipes for inclusion in the glaze database.",
      "The project offers participants practical experience in glaze preparation, material testing and understanding how ceramic materials interact with metallic oxides."
    ],
    "howTitle": "How the cohort works",
    "how": [
      "Participants will meet twice a month on Sunday evenings.",
      "Each practical research session will last approximately three hours.",
      "We will begin by selecting and preparing base glaze recipes.",
      "Different metallic oxides will be added in measured amounts to create variations in colour and surface effects.",
      "Participants will work together to weigh and mix the glaze materials.",
      "The prepared glazes will be applied to ceramic test tiles by dipping.",
      "The test tiles will be labelled, documented and fired.",
      "After firing, we will review and discuss the results, including the colours, textures and surface qualities produced.",
      "The recipes and results will be photographed, recorded and added to the glaze research database."
    ],
    "focusTitle": "Season Focus: Glaze Exploration",
    "focus": [
      "Base glaze formulation and testing.",
      "Systematic exploration of metallic oxide additions.",
      "Colour, texture and surface development.",
      "Collaborative testing, firing and documentation.",
      "Building a comprehensive glaze recipe library."
    ],
    "images": [
      "2025/08/glaze-research-1-1.webp",
      "2025/08/glaze-research-1-11.webp"
    ]
  },
  "gift-cards": {
    "title": "Gift Cards",
    "meta": "Pottery experience gift cards for any class, workshop or open studio session. Delivered by email.",
    "eyebrow": "Pottery by Tolu Studio",
    "heading": "Give the Gift of *Creativity*",
    "intro": "Experience gift cards redeemable for any class, workshop, or open studio session. The perfect present for anyone curious about ceramics.",
    "steps": [
      [
        "Choose an Amount",
        "Select from $50, $75, $100, $150, $200 — or enter any custom amount that feels right."
      ],
      [
        "We Send It",
        "A beautifully designed digital gift card is delivered instantly or on a date you choose."
      ],
      [
        "Book a Class",
        "The recipient uses their unique code to book any class, workshop, or open studio session."
      ]
    ],
    "faq": [
      [
        "Do gift cards expire?",
        "No — Pottery by Tolu Studio gift cards do not expire."
      ],
      [
        "Can I use a gift card for multiple sessions?",
        "Yes. If the gift card value exceeds the cost of one session, the remaining balance stays on the card for future bookings."
      ],
      [
        "How will the recipient receive it?",
        "We send a beautifully designed digital gift card directly to the recipient's email address, either immediately or on your chosen date."
      ],
      [
        "Can I buy a physical gift card?",
        "Currently we issue digital gift cards only. If you'd like a printed version for a special occasion, please contact us directly and we'll arrange it."
      ],
      [
        "What if the class costs more than my gift card?",
        "The recipient can top up the difference at the time of booking. We'll make the process as simple as possible."
      ],
      [
        "Can I get a refund on a gift card?",
        "Gift cards are non-refundable once purchased, but they can be transferred to another person at any time."
      ]
    ]
  },
  "about": {
    "title": "About Tolu",
    "meta": "The story of Tolu and Pottery by Tolu Studio in Winnipeg.",
    "eyebrow": "Pottery by Tolu Studio",
    "heading": "The Story Behind the *Clay*",
    "intro": "From a borrowed wheel in a shared studio to a thriving creative space in Winnipeg — this is the story of Tolu, the clay, and the community that grew around both.",
    "artistTitle": "A Teacher, a Potter, a *Researcher*",
    "story": [
      "My name is Tolu, and I've been throwing clay since 2011. What started as a quiet curiosity — a single Saturday class at a community centre — became something I couldn't put down.",
      "There's a moment every potter knows: when the clay centres beneath your hands and the noise of everything else falls away. That moment changed my life. I've spent the years since trying to give that same feeling to as many people as possible.",
      "I trained formally in ceramic arts and have worked across studios in Canada, the UK, and West Africa — each place teaching me something different about material, patience, and process. In 2019, I opened Pottery by Tolu Studio in Winnipeg with one simple goal: to make pottery feel welcoming, not intimidating."
    ],
    "principlesTitle": "Clay Has No Rules — Only *Principles*",
    "principles": [
      [
        "Patience",
        "Pottery demands patience, and I teach students what it means to build with it."
      ],
      [
        "Community",
        "A studio should feel like a home. I've built this space to be somewhere you look forward to coming back to — where beginners feel safe and experienced makers feel challenged."
      ]
    ],
    "quote": "I don't just teach pottery, I teach students how to communicate with clay.",
    "closingTitle": "Ready to Get Your *Hands Dirty?*",
    "closing": "Whether you've never touched clay or you're looking to deepen your practice, there's a class, workshop, or experience for you. Come say hello — the kettle's always on.",
    "images": [
      "2026/04/20240609_202438_0000.webp",
      "2022/01/me.webp"
    ]
  },
  "portfolio": {
    "title": "Portfolio",
    "meta": "Handcrafted ceramic pieces by Tolu — vases, crystalline glazes, braided pots and functional ware.",
    "eyebrow": "Our Work",
    "heading": "*Portfolio*",
    "intro": "A curated collection of handcrafted ceramic pieces — each shaped with intention, texture, and timeless design."
  },
  "contact": {
    "title": "Contact",
    "meta": "Contact Pottery by Tolu Studio in Winnipeg about classes, private bookings, events and gift cards.",
    "eyebrow": "Booking & Enquiries",
    "heading": "Get in *Touch*",
    "intro": "Book a class, enquire about a private experience, ask about our studio services, or just say hello. We’ll get back to you within one business day.",
    "formNote": "We'll reply within one business day. For urgent bookings or same-week availability, mention it in your message and we'll prioritise your enquiry."
  },
  "feedback": {
    "title": "Feedback",
    "meta": "Send anonymous feedback to Pottery by Tolu Studio.",
    "eyebrow": "Anonymous Feedback",
    "heading": "Your *Feedback*",
    "intro": "Do you have any feedback we can use to improve our service to you? This form is completely anonymous. We do not collect names or email addresses here."
  },
  "refund-policy": {
    "title": "Refund Policy",
    "meta": "Cancellation and refund policy for classes, workshops, private events and gift cards.",
    "eyebrow": "POTTERYBYTOLU STUDIO",
    "heading": "Refund *Policy*",
    "intro": "",
    "sections": [
      [
        "Class & Workshop Cancellations",
        [
          "We understand that plans may change. If you need to cancel your booking, please note that a full refund is only available when cancellation is made at least 3 weeks before the class start date.",
          "Cancellations made less than 3 weeks before the class begins are non-refundable, as your spot has been reserved and materials and scheduling have already been prepared.",
          "Please note that we do not offer rescheduling, so kindly ensure you are available for your selected dates before booking."
        ]
      ],
      [
        "Private Events",
        [
          "For private events and group bookings, a deposit is required to secure your date. Cancellations must be made at least 3 weeks in advance to be eligible for a refund of the deposit. Cancellations made after this period are non-refundable."
        ]
      ],
      [
        "Gift Cards",
        [
          "Gift cards are non-refundable and cannot be exchanged for cash. They do not expire and can be used for any offering at Pottery by Tolu Studio."
        ]
      ]
    ]
  },
  "privacy": {
    "title": "Privacy Policy",
    "meta": "How Pottery by Tolu Studio collects, uses and protects your personal information.",
    "eyebrow": "Pottery by Tolu studio",
    "heading": "Privacy *policy*",
    "intro": "",
    "sections": [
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
          "We share only what is needed with the services that help us run the studio: Square (payments), Cloudflare (website hosting and database), our email provider, Google Calendar (our studio schedule) and Google Analytics (visitor statistics). Some of these services store data outside Canada, where it is subject to the laws of that country."
        ]
      ],
      [
        "Cookies",
        [
          "This website does not use advertising cookies. We use Google Analytics to count visits and see which pages are useful; it sets cookies for that purpose and is not loaded on the payment page. A cookie is also set when studio staff sign in to manage the website."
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
        "Google Calendar (studio staff)",
        [
          "Studio staff can connect their Google Calendar to this website. We use that connection only to add, change and remove the studio’s bookings in the calendar they choose, and to read when they are busy so those times cannot be booked.",
          "We do not use information from Google Calendar for anything else: it is not shared with anyone, not used for advertising and not used to train AI models. Staff can disconnect at any time from the website or from their Google Account, which removes our access. Our use of information received from Google APIs follows the Google API Services User Data Policy, including the Limited Use requirements."
        ]
      ],
      [
        "Changes to this policy",
        [
          "If we change this policy we will post the new version on this page with the date it was last updated."
        ]
      ]
    ]
  }
};
