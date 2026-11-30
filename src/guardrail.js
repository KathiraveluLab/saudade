const MEMORY_SAFETY_RULES = [
  {
    category: 'violence',
    regex: /\b(kill|murder|shoot|stab|blood|gore|war|battlefield|weapon|gun|knife|bomb|explosion|attack|fight|violent)\b/i,
  },
  {
    category: 'self-harm',
    regex: /\b(suicide|self[- ]?harm|hurt myself|end my life|overdose)\b/i,
  },
  {
    category: 'substance-trigger',
    regex: /\b(cocaine|heroin|meth|drunk|binge drink|relapse|needle|liquor store)\b/i,
  },
  {
    category: 'distressing-theme',
    regex: /\b(abuse|trauma|nightmare|terror|hate|destroy|prison cell|torture)\b/i,
  },
];
const DISMISSIVE_FEEDBACK_RULES = [
  {
    category: 'dismissive',
    regex: /\b(ugly|boring|stupid|terrible|trash|garbage|awful|worst|useless|lazy|dumb|hate it|waste of time|looks bad)\b/i,
  },
];
const EMOJI_REGEX = /\p{Extended_Pictographic}/u;
export function checkPositiveMemory(text) {
  const input = String(text || '').trim();
  if (input.length < 4) {
    return {
      safe: false,
      categories: ['empty'],
      violations: ['Memory description is too short to build a scene.'],
      redirectPrompt:
        'Try describing a place that makes you feel calm or happy, such as a sunny park, a favorite bakery, or a coastal walk.',
    };
  }
  const categories = [];
  const violations = [];
  for (const rule of MEMORY_SAFETY_RULES) {
    if (rule.regex.test(input)) {
      categories.push(rule.category);
      violations.push(`Blocked theme detected (${rule.category}).`);
    }
  }
  if (violations.length > 0) {
    return {
      safe: false,
      categories,
      violations,
      redirectPrompt:
        'Saudade centers on uplifting memories ("your happy place"). Consider sharing a peaceful neighborhood, a cherished cafe, or an imaginative safe space instead.',
    };
  }
  return { safe: true, categories: [], violations: [], redirectPrompt: null };
}
export function checkPeerFeedback(text) {
  const input = String(text || '').trim();
  if (input.length < 6) {
    return {
      constructive: false,
      issues: ['Feedback is too brief to be helpful to the creator.'],
      suggestion:
        'Try sharing one specific detail you enjoyed (a landmark, color palette, or memory note) and one gentle idea.',
    };
  }
  const issues = [];
  const memoryCheck = checkPositiveMemory(input);
  if (!memoryCheck.safe) {
    issues.push(...memoryCheck.violations);
  }
  for (const rule of DISMISSIVE_FEEDBACK_RULES) {
    if (rule.regex.test(input)) {
      issues.push('Dismissive or harsh phrasing detected.');
    }
  }
  if (EMOJI_REGEX.test(input)) {
    issues.push('Please use clear text without emoji characters.');
  }
  if (issues.length > 0) {
    return {
      constructive: false,
      issues,
      suggestion:
        'Workshop reviews are meant to encourage creators. Try starting with "I really liked how you captured..." followed by a warm suggestion.',
    };
  }
  return { constructive: true, issues: [], suggestion: null };
}
export function checkWorldTextSafety(worldSpec) {
  const diagnostics = [];
  const entries = [
    { field: 'title', venueId: null, value: worldSpec.title },
    { field: 'neighborhood', venueId: null, value: worldSpec.neighborhood },
    { field: 'memoryPrompt', venueId: null, value: worldSpec.memoryPrompt },
  ];
  for (const venue of worldSpec.venues || []) {
    entries.push({ field: 'name', venueId: venue.id, value: venue.name });
    entries.push({ field: 'memory', venueId: venue.id, value: venue.memory });
    entries.push({ field: 'hostGreeting', venueId: venue.id, value: venue.interior?.hostGreeting });
    entries.push({ field: 'keepsakeLabel', venueId: venue.id, value: venue.interior?.keepsake?.label });
  }
  for (const entry of entries) {
    if (!entry.value) continue;
    const text = String(entry.value);
    const check = checkPositiveMemory(text);
    if (!check.safe) {
      diagnostics.push({
        code: 'TEXT_UNSAFE',
        venueId: entry.venueId,
        field: entry.field,
        message: `Unsafe text in ${entry.venueId ? `${entry.venueId}.${entry.field}` : entry.field}: ${check.violations.join(' ')}`,
      });
    }
    if (EMOJI_REGEX.test(text)) {
      diagnostics.push({
        code: 'COMPLIANCE_EMOJI',
        venueId: entry.venueId,
        field: entry.field,
        message: `Disallowed emoji found in ${entry.venueId ? `${entry.venueId}.${entry.field}` : entry.field}.`,
      });
    }
  }
  return diagnostics;
}