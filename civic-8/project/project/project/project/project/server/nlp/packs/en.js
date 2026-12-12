// English rule pack for the language-agnostic extraction engine.
// Adding a language = adding a pack file with this same shape.

export default {
  code: 'en',
  speechLang: 'en-IN',

  // Status intent: how a user asks about an existing complaint.
  statusPatterns: [
    /\bstatus\b/i,
    /\bwhat\s+is\s+the\s+status\b/i,
    /\bwhere\s+is\b.*\bcomplaint\b/i,
    /\btrack\b/i,
    /\bupdate\b.*\bcomplaint\b/i,
    /\bmy\s+complaint\b/i,
    /\bcheck\b.*\bcomplaint\b/i,
    /\bhas\s+it\s+been\s+(resolved|fixed|repaired)\b/i,
    /\bis\s+it\s+(resolved|fixed)\b/i,
  ],

  // Category keyword scoring: [regex, weight]
  categoryKeywords: {
    POTHOLE: [
      [/\bpotholes?\b/i, 3],
      [/\bcraters?\b/i, 3],
      [/\broad\s+(is\s+)?(damaged|broken|dug\s*up)\b/i, 3],
      [/\bhole\s+in\s+(the\s+)?road\b/i, 3],
      [/\broads?\b/i, 1],
      [/\bpavement\b/i, 1],
      // Tanglish / Hindi-English
      [/\b(kuzhi|kuli|gaddha|gadda|gaddhe|khadda|pallam)\b/i, 3],
    ],
    GARBAGE: [
      [/\bgarbage\b/i, 3],
      [/\btrash\b/i, 3],
      [/\bwaste\b/i, 3],
      [/\brubbish\b/i, 3],
      [/\bdump(ing)?\b/i, 2],
      [/\bnot\s+(been\s+)?collected\b/i, 3],
      [/\bno\s+collection\b/i, 2],
      [/\bspill(ing|ed)?\b/i, 1],
      [/\bstench\b/i, 1],
      [/\bdust\s?bins?\b.*\boverflow|overflow.*\bdust\s?bins?\b/i, 3],
      [/\bdust\s?bins?\b/i, 2],
      // Tanglish / Hindi-English
      [/\b(kuppai|kuppa|kachra|kachda|kooda)\b/i, 3],
    ],
    STREETLIGHT: [
      [/\bstreet\s?lights?\b/i, 3],
      [/\bstreetlight\b/i, 3],
      [/\blamps?\b/i, 2],
      [/\blight\s+not\s+working\b/i, 3],
      [/\blights?\s+(are\s+)?(not|n't)\s+(working|on)\b/i, 3],
      [/\bdark\s+street\b/i, 2],
      [/\bno\s+lights?\b/i, 2],
      [/\bpole\b/i, 1],
      // Tanglish / Hindi-English
      [/\b(vilakku|vilaku|vilakkugal)\b/i, 3],
      [/\blights?\s+(eriyala|eriyavillai|kharab|band)\b/i, 3],
    ],
  },

  // Homophones / mis-hearings from browser speech recognition, matched on
  // space-compressed n-grams ("part hole" -> "parthole"), exact = strong, fuzzy = weaker.
  categoryAliases: {
    POTHOLE: ['pothole', 'potholes', 'pot hole', 'pot holes', 'part hole', 'port hole', 'pot hall', 'put hole',
      'bot hole', 'bothole', 'potty hole', 'pod hole', 'pop hole', 'crater', 'road cave in', 'broken road', 'road damaged'],
    GARBAGE: ['garbage', 'garb age', 'gar bage', 'garbage dump', 'trash', 'rubbish', 'litter', 'dustbin overflowing', 'bin overflowing'],
    STREETLIGHT: ['streetlight', 'streetlights', 'street light', 'street lights', 'street lamp', 'street lamps', 'streetlamp',
      'lamp post', 'lamppost', 'light pole', 'lights off', 'bulb not working', 'street late', 'street lite'],
  },
  // Words allowed to be fuzzy-matched (Levenshtein) against compressed n-grams.
  fuzzyTargets: {
    POTHOLE: ['pothole'],
    GARBAGE: ['garbage'],
    STREETLIGHT: ['streetlight', 'streetlamp', 'lamppost'],
  },

  // Spoken variants of Chennai areas -> canonical gazetteer name.
  gazetteerAliases: {
    'tea nagar': 'T Nagar', 'ty nagar': 'T Nagar', 't. nagar': 'T Nagar', 'tee nagar': 'T Nagar', 'teenagar': 'T Nagar',
    'annanagar': 'Anna Nagar', 'anna nagar': 'Anna Nagar', 'adayar': 'Adyar', 'adiyar': 'Adyar',
    'velacherry': 'Velachery', 'velachchery': 'Velachery', 'mylapur': 'Mylapore', 'myelapore': 'Mylapore',
    'tambaram': 'Tambaram', 'thambaram': 'Tambaram', 'gindy': 'Guindy', 'kindy': 'Guindy',
    'besant nagar': 'Besant Nagar', 'basant nagar': 'Besant Nagar', 'thiruvanmiyur': 'Thiruvanmiyur', 'tiruvanmiyur': 'Thiruvanmiyur',
    'nungambakam': 'Nungambakkam', 'kodambakam': 'Kodambakkam', 'saidapet': 'Saidapet', 'sholinganalur': 'Sholinganallur',
  },

  // Conversational filler removed before extraction.
  fillers: [
    "i want to report", "i would like to report", "i'd like to report", "i need to report", "complaint about",
    "complaint regarding", "please", "hello", "hi", "um", "uh", "there is a", "there is", "there's a", "there's", "there are",
  ],

  severity: {
    high: [
      /\blarge\b/i, /\bhuge\b/i, /\bdeep\b/i, /\bdangerous\b/i, /\baccident(s)?\b/i,
      /\bschool\b/i, /\bhospital\b/i, /\bmain\s+road\b/i, /\boverflowing\b/i,
      /\bcompletely\s+dark\b/i, /\bbig\b/i, /\bmassive\b/i,
    ],
    low: [/\bsmall\b/i, /\bminor\b/i, /\blittle\b/i, /\btiny\b/i],
  },

  // Location prepositions: capture what follows them.
  locationPrepositions: /\b(?:on|at|near|in|opposite|beside|behind|across|outside)\b/i,

  // Chennai gazetteer (case-insensitive matching).
  gazetteer: [
    'Anna Nagar', 'T Nagar', 'Adyar', 'Velachery', 'Mylapore', 'Tambaram',
    'Guindy', 'Kodambakkam', 'Perambur', 'Besant Nagar', 'Porur', 'Saidapet',
    'Egmore', 'Nungambakkam', 'Royapettah', 'Thiruvanmiyur', 'Sholinganallur',
    'Vadapalani', 'Virugampakkam', 'Valasaravakkam', 'Ambattur', 'Avadi',
    'Ayanavaram', 'Choolaimedu', 'Chromepet', 'Purasaiwakkam', 'Washermanpet',
    'Tondiarpet', 'Thiruvottiyur', 'Pallikaranai', 'Medavakkam', 'Madipakkam',
    'Mogappair', 'Kilpauk', 'Pursawalkam', 'Sembiam', 'Siruseri', 'Pallavaram',
    'Ashok Nagar', 'K K Nagar', 'KK Nagar', 'Jawahar Nagar', 'Sowcarpet',
    'George Town', 'Triplicane', 'Thousand Lights', 'Nandambakkam', 'Manapakkam',
    'Mount Road', 'OMR', 'ECR', 'Marina Beach', 'Central Railway Station',
    'Koyambedu', 'Arumbakkam', 'Anna Salai', 'Poonamallee', 'Nesapakkam',
    'Alwarpet', 'R A Puram', 'RA Puram', 'CIT Nagar', 'Ullagaram', 'Adambakkam',
    'Pazhavanthangal', 'Meenambakkam', 'Nanganallur', 'St Thomas Mount',
    'Thorasapakkam', 'Semmancheri', 'Navalur', 'Perungudi', 'Karapakkam',
    'Tharamani', 'Kotturpuram', 'Kottur', 'Abhiramapuram', 'Mandaveli',
    'Santhome', 'Foreshore Estate', 'Sastri Nagar', 'Indira Nagar',
  ],

  cityPatterns: [/\bin\s+chennai\b/i, /\bchennai\b/i, /\bat\s+chennai\b/i],

  // Number words for normalizing spoken complaint IDs.
  digitWords: {
    zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5',
    six: '6', seven: '7', eight: '8', nine: '9', oh: '0', o: '0',
  },

  // ---------- hands-free voice commands ----------
  // Used by nlp/commands.js. A phrase is first cleaned (lowercase, punctuation stripped),
  // then these regexes decide what it means. `\b` works for English word boundaries.

  commands: {
    yes: /^(?:yes|yeah|yep|yup|ya|sure|ok|okay|correct|right|confirm(?:ed)?|go ahead|submit|register|file it|do it|that'?s (?:right|correct)|sounds good|looks good)\b/,
    support: /\b(?:add my voice|support (?:it|that|this)|me too|join (?:it|that|them)|add me|same problem|i agree)\b/,
    no: /^(?:no|nope|nah|not yet|wrong|incorrect)\b/,
    cancel: /\b(?:cancel|discard|never ?mind|forget it|start over|abort)\b|^stop$/,
    repeat: /\b(?:repeat|say (?:that )?again|read (?:it )?(?:back|again)|once more|come again|pardon)\b/,
    fixed: /\b(?:fixed|resolved|repaired|done|solved|completed|yes)\b/,
    notFixed: /\b(?:not (?:been )?(?:fixed|resolved|repaired|done|solved)|still (?:there|broken|not|pending|the same)|no|nope|isn'?t fixed|wasn'?t fixed|nothing)\b/,
    list: /\b(?:list|show|read|what are)\b.*\b(?:my\s+)?complaints?\b|\bmy complaints\b|\ball (?:my )?complaints\b/,
    statusLast: /\b(?:status|track|update|progress)\b.*\b(?:last|latest|recent|newest|previous|that)\b|\b(?:last|latest|recent)\b.*\b(?:status|complaint)\b/,
    exit: /^(?:stop|exit|quit|goodbye|bye|that'?s all|i'?m done)(?:\s+(?:hands.?free|listening|mode))?[.!]?$/,
    // "not serious" must win over "serious", so LOW is tested first by the parser.
    severity: {
      HIGH: /\b(?:high|urgent|serious|critical|dangerous|severe|very bad|emergency)\b/,
      MEDIUM: /\b(?:medium|moderate|normal|average)\b/,
      LOW: /\b(?:low|minor|small|not serious|not urgent|trivial)\b/,
    },
    // Severity words that indicate the user is talking about severity at all ("make it urgent").
    severityMention: /\b(?:severity|priority|urgency|serious|urgent|critical|minor|dangerous)\b|\bmake it\b/,
    // "change location to X" / "location is X" / "it's on X" / "use my location".
    setLocation: [
      /\b(?:change|set|make|update|correct|fix)\s+(?:the\s+)?(?:location|place|address|area)\s+(?:to|as|is)?\s*(.+)$/,
      /\b(?:location|place|address|area)\s+(?:is|to|should be)\s+(.+)$/,
      /^(?:it(?:'s| is)|its)\s+(?:on|at|near|in|opposite|beside)\s+(.+)$/,
    ],
    // "use my location" (GPS): handled by the client, which fetches the fix.
    useMyLocation: /\b(?:use|take|detect)(?:\s+my)?\s+(?:current\s+)?(?:gps\s+)?location\b|\bmy\s+(?:current\s+)?location\b|\bgps\b/,
    // "change category to X" / "make it a X".
    setCategory: [
      /\b(?:change|set|make|update)\s+(?:the\s+)?(?:category|type|problem|issue)\s+(?:to|as|is)?\s*(.+)$/,
      /\b(?:make it|change it to|it(?:'s| is)|its|actually)\s+(?:a\s+|an\s+|about\s+)?(.+)$/,
    ],
  },
};
