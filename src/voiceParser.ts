import type { ParameterConfig } from './types';

export type VoiceCommand = 'repeat' | 'correct' | 'skip' | 'stop' | 'help';
export type ConfirmationIntent = 'yes' | 'no' | 'recheck' | 'confirm';

export interface ParsedVoiceResult {
  kind: 'command' | 'confirmation' | 'numeric' | 'passfail' | 'unknown';
  command?: VoiceCommand;
  confirmation?: ConfirmationIntent;
  numericValue?: number;
  passFailValue?: 'PASS' | 'FAIL';
  implausible?: boolean;
  suggestedValue?: number;
  normalizedTranscript: string;
}

/** Levenshtein edit distance (used for <= 1 fuzzy matching on accents/misheard words). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const al = a.length;
  const bl = b.length;
  if (Math.abs(al - bl) > 2) return 99;
  const dp: number[] = Array.from({ length: bl + 1 }, (_, i) => i);
  for (let i = 1; i <= al; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= bl; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[bl];
}

function matchWithFuzzy(token: string, dictionary: readonly string[]): boolean {
  if (dictionary.includes(token)) return true;
  if (token.length < 4) return false;
  for (const word of dictionary) {
    if (word.length >= 4 && levenshtein(token, word) <= 1) {
      return true;
    }
  }
  return false;
}

const COMMAND_MAP: Record<VoiceCommand, string[]> = {
  repeat: [
    'repeat', 'again', 'dobara', 'dobaara', 'phir', 'phirse', 'fir', 'firse',
    'दोबारा', 'फिर', 'फिरसे', 'marupadi', 'marupadiyum', 'thirumba',
    'மறுபடியும்', 'திரும்ப', 'malli', 'inkosari', 'మళ్ళీ', 'మరోసారి',
  ],
  correct: [
    'correct', 'change', 'edit', 'fix', 'modify', 'sudhar', 'badlo',
    'सुधार', 'बदलो', 'maathu', 'maatru', 'மாற்று', 'marchu', 'మార్చు', 'diddu',
  ],
  skip: [
    'skip', 'chhodo', 'chodo', 'aage', 'छोड़ो', 'आगे', 'vidu', 'aduthu',
    'விடு', 'அடுத்து', 'vadiley', 'vadhiley', 'taruvata', 'వదిలేయ్', 'తరువాత',
  ],
  stop: [
    'stop', 'cancel', 'exit', 'quit', 'ruko', 'band', 'बंद', 'रुको',
    'nillu', 'niruthu', 'நிறுத்து', 'aagu', 'aapey', 'ఆపు', 'ఆపేయ్',
  ],
  help: [
    'help', 'madad', 'madat', 'sahayata', 'मदद', 'सहायता',
    'udavi', 'uthavi', 'உதவி', 'sahayam', 'సహాయం',
  ],
};

const CONFIRMATION_MAP: Record<ConfirmationIntent, string[]> = {
  yes: [
    'yes', 'yeah', 'yep', 'haan', 'ha', 'han', 'ji', 'sahi',
    'हां', 'हाँ', 'जी', 'सही', 'aama', 'aamam', 'ஆமா', 'ஆமாம்',
    'avunu', 'aunu', 'అవును', 'okay', 'ok',
  ],
  no: [
    'no', 'nope', 'nah', 'nahi', 'nahin', 'na', 'galat',
    'नहीं', 'ना', 'गलत', 'illa', 'illai', 'இல்லை',
    'kadu', 'kaadu', 'ledu', 'కాదు', 'లేదు',
  ],
  recheck: [
    'recheck', 're-check', 'check', 'dobara', 'marupadi', 'malli',
  ],
  confirm: [
    'confirm', 'confirmed', 'save', 'log', 'pakka', 'पक्का', 'urudhi', 'உறுதி', 'nirdharinchu',
  ],
};

const PASS_WORDS = [
  'pass', 'ok', 'okay', 'good', 'fine', 'clear', 'clean',
  'theek', 'thik', 'sahi', 'achha', 'accha', 'badiya', 'badhiya',
  'ठीक', 'अच्छा', 'सही', 'बढ़िया',
  'nalladhu', 'nalla', 'sari', 'நல்லது', 'சரி',
  'bagundi', 'baagundi', 'manchidi', 'బాగుంది', 'మంచిది', 'సరి',
];

const FAIL_WORDS = [
  'fail', 'failed', 'bad', 'defect', 'defective', 'reject', 'rejected', 'crack', 'scratch', 'dent',
  'kharab', 'kharaab', 'galat', 'ganda', 'bekar', 'toota',
  'खराब', 'गलत', 'बेकार', 'टूटा',
  'sariyillai', 'seriyillai', 'mosam', 'ketta', 'சரியில்லை', 'மோசம்',
  'bagaledu', 'baagaledu', 'chedda', 'పాడైంది', 'బాగాలేదు', 'చెడ్డ',
];

const UNIT_AND_NOISE_WORDS = new Set([
  'mm', 'millimeter', 'millimeters', 'millimetre', 'millimetres', 'mili', 'cm', 'centimeter',
  'मिलीमीटर', 'मिमी', 'மிமீ', 'மில்லிமீட்டர்', 'మిమీ', 'మిల్లీమీటర్',
  'length', 'hole', 'dia', 'diameter', 'surface', 'reading', 'value', 'is', 'hai', 'irukku', 'undi',
  'lambai', 'neelam', 'podavu', 'लंबाई', 'नीलम', 'పొడవు',
]);

const DECIMAL_WORDS = new Set([
  'point', 'dot', 'decimal',
  'dashamlav', 'dashmalav', 'दशमलव', 'बिंदु', 'bindu',
  'pulli', 'புள்ளி',
  'chukka', 'binduvu', 'చుక్క', 'బిందువు',
]);

// Combined multilingual number word dictionary (en-IN, hi-IN, ta-IN, te-IN)
const NUMBER_WORDS: Record<string, number> = {
  // English
  zero: 0, oh: 0, o: 0,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,

  // Hindi (Romanized + Devanagari)
  shunya: 0, zero_hi: 0, 'शून्य': 0,
  ek: 1, 'एक': 1,
  do: 2, 'दो': 2,
  teen: 3, 'तीन': 3,
  chaar: 4, char: 4, 'चार': 4,
  paanch: 5, panch: 5, 'पांच': 5, 'पाँच': 5,
  chhe: 6, che: 6, chhah: 6, 'छह': 6, 'छे': 6,
  saat: 7, sat: 7, 'सात': 7,
  aath: 8, ath: 8, 'आठ': 8,
  nau: 9, 'नौ': 9,
  das: 10, 'दस': 10,
  gyarah: 11, 'ग्यारह': 11,
  barah: 12, baarah: 12, 'बारह': 12,
  terah: 13, 'तेरह': 13,
  chaudah: 14, 'चौदह': 14,
  pandrah: 15, 'पंद्रह': 15,
  solah: 16, 'सोलह': 16,
  satrah: 17, 'सत्रह': 17,
  atharah: 18, 'अठारह': 18,
  unnees: 19, 'उन्नीस': 19,
  bees: 20, 'बीस': 20,
  pachis: 25, pachchees: 25, 'पच्चीस': 25,
  tees: 30, 'तीस': 30,
  chalis: 40, chaalis: 40, 'चालीस': 40,
  ektalis: 41, bayalis: 42, taintalis: 43, chauvalis: 44,
  paintalis: 45, 'पैंतालीस': 45, chhiyalis: 46, saintalis: 47, adtalis: 48, unchas: 49,
  pachas: 50, pachaas: 50, 'पचास': 50,
  saath: 60, 'साठ': 60,
  sattar: 70, 'सत्तर': 70,
  assi: 80, 'अस्सी': 80,
  nabbe: 90, 'नब्बे': 90,
  sau: 100, 'सौ': 100,

  // Tamil (Romanized + Tamil script)
  poojyam: 0, 'பூஜ்ஜியம்': 0,
  onnu: 1, ondru: 1, 'ஒன்று': 1, 'ஒண்ணு': 1,
  rendu: 2, irandu: 2, 'இரண்டு': 2, 'ரெண்டு': 2,
  moonu: 3, moondru: 3, 'மூன்று': 3, 'மூணு': 3,
  naalu: 4, naangu: 4, 'நான்கு': 4, 'நாலு': 4,
  anju: 5, aindhu: 5, 'ஐந்து': 5, 'அஞ்சு': 5,
  aaru: 6, 'ஆறு': 6,
  ezhu: 7, elu: 7, 'ஏழு': 7,
  ettu: 8, 'எட்டு': 8,
  onbadhu: 9, ombadhu: 9, 'ஒன்பது': 9,
  paththu: 10, pathu: 10, 'பத்து': 10,
  pannirendu: 12, pannendu: 12, 'பன்னிரண்டு': 12,
  irupadhu: 20, iruvathu: 20, 'இருபது': 20,
  muppadhu: 30, muppathu: 30, 'முப்பது': 30,
  naarpadhu: 40, naappadhu: 40, 'நாற்பது': 40,
  aimbadhu: 50, ambadhu: 50, 'ஐம்பது': 50,
  arupadhu: 60, 'அறுபது': 60,
  ezhupadhu: 70, 'எழுபது': 70,
  enbadhu: 80, 'என்பது': 80,
  thonnooru: 90, 'தொண்ணூறு': 90,
  nooru: 100, 'நூறு': 100,

  // Telugu (Romanized + Telugu script)
  sunna: 0, 'సున్నా': 0,
  okati: 1, 'ఒకటి': 1,
  // rendu is shared with Tamil (2)
  'రెండు': 2,
  moodu: 3, 'మూడు': 3,
  naalugu: 4, nalugu: 4, 'నాలుగు': 4,
  aidu: 5, 'ఐదు': 5,
  // aaru is shared with Tamil (6)
  'ఆరు': 6,
  edu: 7, yedu: 7, 'ఏడు': 7,
  enimidi: 8, 'ఎనిమిది': 8,
  tommidi: 9, 'తొమ్మిది': 9,
  padi: 10, 'పది': 10,
  pannendu_te: 12, 'పన్నెండు': 12,
  iravai: 20, 'ఇరవై': 20,
  muppai: 30, 'ముప్పై': 30,
  nalabhai: 40, nalabhai_te: 40, 'నలభై': 40,
  yabhai: 50, 'యాభై': 50,
  aravai: 60, 'అరవై': 60,
  debbai: 70, 'డెబ్బై': 70,
  enabhai: 80, 'ఎనభై': 80,
  tombhai: 90, 'తొంబై': 90,
  vanda: 100, 'వంద': 100,
};

const ALL_NUMBER_KEYS = Object.keys(NUMBER_WORDS);

function lookupNumberWord(token: string): number | null {
  if (token in NUMBER_WORDS) return NUMBER_WORDS[token];
  if (token.length >= 4) {
    for (const key of ALL_NUMBER_KEYS) {
      if (key.length >= 4 && levenshtein(token, key) <= 1) {
        return NUMBER_WORDS[key];
      }
    }
  }
  return null;
}

/**
 * Converts a sequence of numeric tokens (digits or number words) into a number.
 * Supports:
 * - "forty five" -> 45
 * - "four five" (digit-by-digit) -> 45
 * - "forty five point two" -> 45.2
 * - "forty five point rendu" -> 45.2 (mixed language!)
 */
function parseNumericTokens(tokens: string[]): number | null {
  // First, check if there's an explicit decimal number token like "45.2"
  for (const tok of tokens) {
    if (/^\d+\.\d+$/.test(tok)) {
      const val = parseFloat(tok);
      if (!Number.isNaN(val)) return val;
    }
  }

  // Split by decimal point word or "."
  const decimalIdx = tokens.findIndex(
    (t) => t === '.' || DECIMAL_WORDS.has(t) || (t.length >= 4 && [...DECIMAL_WORDS].some((d) => levenshtein(t, d) <= 1))
  );

  const parseSide = (sideTokens: string[], isFraction: boolean): string | null => {
    const nums: number[] = [];
    for (const tok of sideTokens) {
      if (/^\d+$/.test(tok)) {
        nums.push(parseInt(tok, 10));
        continue;
      }
      const wordVal = lookupNumberWord(tok);
      if (wordVal !== null) {
        nums.push(wordVal);
      }
    }
    if (nums.length === 0) return null;

    if (isFraction) {
      // e.g. "two five" -> "25", "two" -> "2", "15" -> "15"
      return nums.map((n) => String(n)).join('');
    }

    // Whole part:
    // If single number -> return it
    if (nums.length === 1) return String(nums[0]);

    // Check if digit-by-digit (all single digits 0..9, e.g. "four five" -> 45)
    if (nums.every((n) => n >= 0 && n <= 9)) {
      return nums.map((n) => String(n)).join('');
    }

    // Standard additive/multiplicative composition (e.g. "forty five" -> 45, "one hundred twenty" -> 120)
    let total = 0;
    let current = 0;
    for (const n of nums) {
      if (n === 100) {
        current = (current === 0 ? 1 : current) * 100;
      } else if (n >= 20 && current > 0 && current < 10) {
        // e.g. "four twenty" is unusual, but handle gracefully
        total += current;
        current = n;
      } else {
        current += n;
      }
    }
    total += current;
    return String(total);
  };

  if (decimalIdx !== -1) {
    const intPart = parseSide(tokens.slice(0, decimalIdx), false);
    const fracPart = parseSide(tokens.slice(decimalIdx + 1), true);
    if (intPart !== null && fracPart !== null) {
      return parseFloat(`${intPart}.${fracPart}`);
    }
    if (intPart !== null) return parseFloat(intPart);
    return null;
  }

  // Handle inline decimal attached to word or number like "45.2" already handled above;
  // check if any token has a dot inside like "45.2mm"
  const intOnly = parseSide(tokens, false);
  return intOnly !== null ? parseFloat(intOnly) : null;
}

export function checkImplausible(value: number, param: ParameterConfig): { implausible: boolean; suggestedValue?: number } {
  if (param.type !== 'numeric' || param.nominal === undefined || param.nominal === 0) {
    return { implausible: false };
  }
  const nominal = param.nominal;
  const tooLow = value < 0.2 * nominal;
  const tooHigh = value > 3.0 * nominal;

  if (!tooLow && !tooHigh) {
    return { implausible: false };
  }

  // Check for missing decimal (e.g. "452" for nominal 45.0 -> 45.2, or "121" for nominal 12.0 -> 12.1)
  const candidates = [value / 10, value / 100, value * 10];
  let bestCandidate: number | undefined;
  let bestDiff = Infinity;
  for (const c of candidates) {
    if (c >= 0.5 * nominal && c <= 1.5 * nominal) {
      const diff = Math.abs(c - nominal);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestCandidate = Math.round(c * 1000) / 1000;
      }
    }
  }

  return {
    implausible: true,
    suggestedValue: bestCandidate,
  };
}

export function parseVoiceInput(
  rawTranscript: string,
  expectedParam?: ParameterConfig,
  mode: 'reading' | 'readback' | 'out_of_spec' | 'implausible' = 'reading'
): ParsedVoiceResult {
  const cleaned = rawTranscript
    .toLowerCase()
    .replace(/,/g, ' ')
    .replace(/(\d)\.(\d)/g, '$1.$2')
    .replace(/([a-zA-Z\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F])(\d)/g, '$1 $2')
    .replace(/(\d)([a-zA-Z\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F])/g, '$1 $2')
    .trim();

  const rawTokens = cleaned.split(/\s+/).filter(Boolean);

  // Strip unit words & parameter name words (except keep tokens for command check first)
  for (const [cmd, words] of Object.entries(COMMAND_MAP) as [VoiceCommand, string[]][]) {
    if (rawTokens.some((tok) => matchWithFuzzy(tok, words))) {
      return {
        kind: 'command',
        command: cmd,
        normalizedTranscript: cleaned,
      };
    }
  }

  // In confirmation states (READBACK, OUT_OF_SPEC_CONFIRM, IMPLAUSIBLE_CONFIRM), prioritize confirmations
  if (mode === 'readback' || mode === 'out_of_spec' || mode === 'implausible') {
    if (mode === 'out_of_spec') {
      if (rawTokens.some((t) => matchWithFuzzy(t, CONFIRMATION_MAP.recheck))) {
        return { kind: 'confirmation', confirmation: 'recheck', normalizedTranscript: cleaned };
      }
      if (rawTokens.some((t) => matchWithFuzzy(t, [...CONFIRMATION_MAP.confirm, ...CONFIRMATION_MAP.yes]))) {
        return { kind: 'confirmation', confirmation: 'confirm', normalizedTranscript: cleaned };
      }
    }

    if (rawTokens.some((t) => matchWithFuzzy(t, CONFIRMATION_MAP.no))) {
      return { kind: 'confirmation', confirmation: 'no', normalizedTranscript: cleaned };
    }
    if (rawTokens.some((t) => matchWithFuzzy(t, [...CONFIRMATION_MAP.yes, ...CONFIRMATION_MAP.confirm]))) {
      return { kind: 'confirmation', confirmation: 'yes', normalizedTranscript: cleaned };
    }
  }

  // Filter out unit and filler words (also ignore dynamic parameter aliases)
  const paramAliases = new Set(
    (expectedParam?.voiceAliases ?? []).map((a) => a.toLowerCase().trim())
  );
  const filteredTokens = rawTokens.filter(
    (t) => !UNIT_AND_NOISE_WORDS.has(t) && !paramAliases.has(t)
  );

  // Pass/Fail parameter parsing
  if (expectedParam?.type === 'passfail') {
    if (filteredTokens.some((t) => matchWithFuzzy(t, FAIL_WORDS))) {
      return {
        kind: 'passfail',
        passFailValue: 'FAIL',
        normalizedTranscript: cleaned,
      };
    }
    if (filteredTokens.some((t) => matchWithFuzzy(t, PASS_WORDS))) {
      return {
        kind: 'passfail',
        passFailValue: 'PASS',
        normalizedTranscript: cleaned,
      };
    }
    return { kind: 'unknown', normalizedTranscript: cleaned };
  }

  // Numeric parameter parsing
  const numeric = parseNumericTokens(filteredTokens);
  if (numeric !== null && !Number.isNaN(numeric)) {
    const implausibility = expectedParam
      ? checkImplausible(numeric, expectedParam)
      : { implausible: false };
    return {
      kind: 'numeric',
      numericValue: Math.round(numeric * 1000) / 1000,
      implausible: implausibility.implausible,
      suggestedValue: implausibility.suggestedValue,
      normalizedTranscript: cleaned,
    };
  }

  return { kind: 'unknown', normalizedTranscript: cleaned };
}
