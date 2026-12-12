export interface QAChecklist10 {
  zeroPlaceholders: boolean;
  zeroFakeSocialProof: boolean;
  zeroGenericOpeners: boolean;
  zeroFluff: boolean;
  founderNameUsed: boolean;
  bookingLinkIncluded: boolean;
  visualGapSpecific: boolean;
  concreteDirections: boolean;
  verticalToneMatched: boolean;
  under500WordsWithPs: boolean;
}

export interface StudioQaProspectInput {
  Contact_Name?: string;
  Company?: string;
  Industry?: string;
  Founder_Background?: string;
  Key_Facts?: string;
  Visual_Gap?: string;
  Outreach_Angle?: string;
  generatedSubject?: string;
  generatedBody?: string;
}

export const BANNED_GENERIC_OPENERS = [
  'hope this email finds you well',
  'hope you are having a great week',
  'hope all is well',
  'my name is',
  'i came across your website',
  'just wanted to touch base',
  'reaching out to see if',
];

export const BANNED_FLUFF_PHRASES = [
  'synergy',
  'leverage',
  'scalable solutions',
  'scalable solution',
  'circle back',
  'pick your brain',
  'take your business to the next level',
  'game changer',
  'game-changer',
  'revolutionary solution',
  'best-in-class',
  'bump this to the top of your inbox',
];

const STOP_WORDS = new Set([
  'their',
  'current',
  'photos',
  'images',
  'website',
  'brand',
  'which',
  'without',
  'through',
  'about',
  'visual',
  'studio',
  'product',
  'products',
  'looks',
  'feeling',
  'could',
  'should',
  'would',
  'these',
  'those',
]);

export function evaluate10Rules(prospect: StudioQaProspectInput): {
  rules: { id: keyof QAChecklist10; label: string; passed: boolean; hint: string }[];
  passedCount: number;
  allPassed: boolean;
  wordCount: number;
  subjectLength: number;
  clichesFound: string[];
  openersFound: string[];
} {
  const subject = prospect.generatedSubject || '';
  const body = prospect.generatedBody || '';
  const lowerBody = body.toLowerCase();
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  const rawContact = (prospect.Contact_Name || '').trim();
  const firstName = rawContact ? rawContact.split(/\s+/)[0].toLowerCase() : '';

  const suppliedDossierLower = [
    prospect.Founder_Background || '',
    prospect.Key_Facts || '',
    prospect.Visual_Gap || '',
    prospect.Outreach_Angle || '',
    prospect.Company || '',
  ]
    .join(' ')
    .toLowerCase();

  // 1. Zero Placeholders
  const hasPlaceholderChars =
    /\[[^\]]+\]|\{[^}]+\}|{{[^}]+}}|<[A-Z0-9_\s]{2,}>|\bTBD\b|\bINSERT_[A-Z0-9_]+\b/.test(
      subject + '\n' + body
    );

  // 2. Zero Generic Openers
  const openersFound = BANNED_GENERIC_OPENERS.filter((o) => lowerBody.includes(o));
  const genericGreeting =
    /\b(hi there|hello there|dear team|to whom it may concern)\b/i.test(body);

  // 3. Zero Fluff
  const clichesFound = BANNED_FLUFF_PHRASES.filter((c) => lowerBody.includes(c));

  // 4. Zero Unverified Proof / Fabricated Stats (checks numbers/claims against supplied dossier)
  const statClaims =
    body.match(
      /(?:\$\d[\d,.]*[km]?|\b\d+(?:\.\d+)?%|\b\d+x\b|\b\d[\d,]*\+?\s*(?:clients|brands|founders|customers|shoots|awards|units|reviews)\b)/gi
    ) || [];
  const ungroundedStat = statClaims.some(
    (claim) => !suppliedDossierLower.includes(claim.trim().toLowerCase())
  );
  const fakeSocialPhrase =
    /\b(case study|we helped [a-z0-9]+|our past client|we've worked with|worked with leading|award-winning|proven roi)\b/i.test(
      body
    );
  const unverifiedProofDetected = ungroundedStat || fakeSocialPhrase;

  // 5. Founder Addressed in Salutation / Opening Lines
  const firstTwoLines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' ')
    .toLowerCase();
  const escapedFirst = firstName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const firstNameRegex = firstName ? new RegExp(`\\b${escapedFirst}\\b`, 'i') : null;
  const founderUsed =
    Boolean(firstName) &&
    firstName !== 'founder' &&
    Boolean(firstNameRegex?.test(firstTwoLines)) &&
    !genericGreeting;

  // 6. Booking Link CTA
  const bookingIncluded = lowerBody.includes('ivoragraphica.lovable.app');

  // 7. Specific Visual Gap Grounded in Prospect's Supplied Gap
  const gapTokens = (prospect.Visual_Gap || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4 && !STOP_WORDS.has(t));
  const uniqueGapTokens = Array.from(new Set(gapTokens));
  const matchedGapTokens = uniqueGapTokens.filter((tok) => lowerBody.includes(tok));
  const requiredMatches = uniqueGapTokens.length >= 3 ? 2 : 1;
  const visualGapMentioned =
    Boolean((prospect.Visual_Gap || '').trim()) &&
    uniqueGapTokens.length > 0 &&
    matchedGapTokens.length >= requiredMatches;

  // 8. 2-3 Substantive Numbered Visual Directions
  const dir1Match = body.match(/(?:^|\n)\s*1\.\s+([^\n]+)/);
  const dir2Match = body.match(/(?:^|\n)\s*2\.\s+([^\n]+)/);
  const hasDirections =
    Boolean(dir1Match && dir1Match[1].trim().length >= 20) &&
    Boolean(dir2Match && dir2Match[1].trim().length >= 20);

  // 9. Subject <=60 chars + Vertical Imagery Vocabulary
  const hasPs = /(?:^|\n)\s*p\.s\./i.test(body);
  const hasEmojiInSubject = /[\u{1F300}-\u{1FAFF}]/u.test(subject);
  const subjectOk = subject.trim().length > 0 && subject.trim().length <= 60 && !hasEmojiInSubject;
  const under500 = words > 0 && words <= 500;

  const industryLower = (prospect.Industry || '').toLowerCase();
  const verticalKeywordMap: { match: RegExp; vocab: RegExp }[] = [
    {
      match: /fashion|apparel|clothing/,
      vocab: /drop|collection|silhouette|drape|weave|fabric|knit|cotton|stitch|garment|lookbook/i,
    },
    {
      match: /beauty|skin|cosmetic/,
      vocab: /skin|serum|texture|formulation|pigment|finish|ingredient|barrier|dew|cream|oil|dropper/i,
    },
    {
      match: /active|sport|fitness/,
      vocab: /movement|performance|runner|train|stretch|compression|outdoor|ripstop|trail|athlete/i,
    },
    {
      match: /jewelry|jewellery|accessory/,
      vocab: /sculpture|pearl|gold|silver|clasp|nacre|hardware|facet|handcrafted|piece|metal/i,
    },
    {
      match: /home|decor|interior|ceramic|craft/,
      vocab: /room|light|stone|wood|craft|space|vessel|table|provenance|glaze|grain/i,
    },
  ];
  const matchedRule = verticalKeywordMap.find((v) => v.match.test(industryLower));
  const fallbackCraftVocab =
    /lighting|macro|texture|composition|shadow|backdrop|detail|editorial|motion|framing|still/i;
  const verticalVocabPassed = matchedRule
    ? matchedRule.vocab.test(body)
    : words >= 50 && fallbackCraftVocab.test(body);

  const rules: { id: keyof QAChecklist10; label: string; passed: boolean; hint: string }[] = [
    {
      id: 'zeroPlaceholders',
      label: 'Zero Placeholders',
      passed: !hasPlaceholderChars,
      hint: 'Remove any [brackets], {braces}, {{vars}}, or TBD tags.',
    },
    {
      id: 'zeroFakeSocialProof',
      label: 'Zero Fake Proof',
      passed: !unverifiedProofDetected,
      hint: 'Remove unverified stats, dollar/percentage claims, awards, or case studies not in the dossier.',
    },
    {
      id: 'zeroGenericOpeners',
      label: 'Zero Generic Openers',
      passed: openersFound.length === 0 && !genericGreeting,
      hint: openersFound.length > 0 ? `Remove: "${openersFound[0]}"` : 'Open with a brand-specific observation.',
    },
    {
      id: 'zeroFluff',
      label: 'Zero Fluff / Buzzwords',
      passed: clichesFound.length === 0,
      hint: clichesFound.length > 0 ? `Replace: "${clichesFound[0]}"` : 'Cut buzzwords like synergy or leverage.',
    },
    {
      id: 'founderNameUsed',
      label: 'Founder Addressed',
      passed: founderUsed,
      hint: rawContact
        ? `Address ${rawContact} by first name in the opening greeting.`
        : 'Enter the actual founder name (not generic).',
    },
    {
      id: 'bookingLinkIncluded',
      label: 'Studio Link CTA',
      passed: bookingIncluded,
      hint: 'Include ivoragraphica.lovable.app in CTA & sign-off.',
    },
    {
      id: 'visualGapSpecific',
      label: 'Specific Visual Gap',
      passed: visualGapMentioned,
      hint: 'Reference specific terms from the supplied Visual Gap in the body.',
    },
    {
      id: 'concreteDirections',
      label: '2–3 Visual Directions',
      passed: hasDirections,
      hint: 'Include 2+ substantive numbered visual concepts (1., 2., 3.).',
    },
    {
      id: 'verticalToneMatched',
      label: 'Subject ≤60 & Vertical Tone',
      passed: subjectOk && verticalVocabPassed,
      hint: !subjectOk
        ? 'Keep subject ≤60 characters with zero emojis.'
        : `Use tactile ${prospect.Industry || 'vertical'}-specific imagery vocabulary.`,
    },
    {
      id: 'under500WordsWithPs',
      label: 'Under 500w + P.S.',
      passed: under500 && hasPs,
      hint: !hasPs ? 'Add a 1-sentence P.S. insight.' : 'Trim email under 500 words.',
    },
  ];

  const passedCount = rules.filter((r) => r.passed).length;
  return {
    rules,
    passedCount,
    allPassed: passedCount === 10,
    wordCount: words,
    subjectLength: subject.trim().length,
    clichesFound,
    openersFound,
  };
}
