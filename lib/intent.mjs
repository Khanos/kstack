export function activeText(goal) {
  return goal.toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, ' ')
    .replace(/\b(?:do not|don't|never|avoid|skip|without|no (?=new|database|merge|merging|deployment|shipping|push|release)|not to)\b[^.!?;,]*?(?=[.!?;,]|\b(?:but|instead|then|just|please|only|rather)\b|$)/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

const READ_ONLY_LEADING = /^(?:please )?(?:explain|describe|show me how|tell me how|how (?:can|do|does|would)|why (?:does|did|is))\b/;

// Specific operations take precedence over mentions of the subject.
const intents = [
  ['investigation', READ_ONLY_LEADING],
  ['pause-safely', /\b(?:(?:save|leave|record|write)\b.*?(?:progress|handoff|state|checkpoint)|pause safely)\b/],
  ['session-pickup', /\b(?:where did we leave off|pick up where|resume work)\b/],
  ['authoring-a-skill', /\b(?:(?:create|author|write|update|edit).*?(?:skill\.md|deployment skill|agent skill))\b/],
  ['eval', /\b(?:(?:eval|evaluate|measure|assess|compare).*?(?:prompt|skill|agent accuracy|agent behavior))\b/],
  ['hillclimb', /\b(?:hillclimb|(?:metric|accuracy|score).*?(?:iterate|each improvement|per commit))\b/],
  ['alignment', /\b(?:interview me|ask me|define .{0,30}criteria|decide what|not sure|unclear|narrow the scope|no success criteria)\b/],
  ['multi-phase-plan', /\b(?:multi.phase|phased plan|into phases|plan only)\b/],
  ['worktree-cleanup', /\b(?:(?:audit|clean up|prune|remove|list).*?worktrees?)\b/],
  ['trace-forensics', /\b(?:cpu profile|cpu trace|flame graph|cpuprofile|heap snapshot)\b/],
  ['runtime-forensics', /\b(?:(?:instrument|probes?).*?(?:live|running|process|worker|server))\b/],
  ['research', /\b(?:(?:compare|research|alternatives to|primary sources|look up).*?(?:libraries|library|docs|documentation|approaches|sdk|sources))\b/],
  ['investigation', /\b(?:read[\s-]only|explain|walk me through|where does|what changed|find out|show me where|investigate|how does|something is wrong)\b/],
  ['babysit', /\b(?:(?:monitor|keep|watching|resolve).*?(?:ci|pr|pull request|review threads))\b/],
  ['code-review', /\b(?:(?:review|read|inspect|look over) (?:[\w-]+ ){0,4}(?:pr|pull request|diff|branch|changes))\b/],
  ['visual-parity', /\b(?:(?:match\w*|like|pixel).*?(?:screenshot|figma|mock|pixel))\b/],
  ['prototype', /\b(?:disposable|throwaway|prototype)\b/],
  ['bug-fix', /^(?:please )?fix\b/],
  ['opening-a-pr', /\b(?:(?:open|create|draft|submit).*?(?:pr|pull request))\b/],
  ['shipping', /\b(?:^(?:please )?merge (?:[\w-]+ ){0,3}(?:pr|pull request))\b/],
  ['autonomous-run', /\b(?:on your own|autonomously)\b/],
  ['refactoring', /\b(?:consolidate|refactor|extract|reorganize|preserving .{0,20}contract)\b/],
  ['bug-fix', /\b(?:correct|typo|misspell\w*|spelling mistake)\b/],
  ['feature', /\b(?:^(?:please )?(?:add|implement|let users|enable|introduce|(?:small )?change to))\b/],
];

export function selectIntent(goal, text, rules) {
  if (READ_ONLY_LEADING.test(text)) return 'investigation';
  const queue = /\b(?:autopilot|stack|queue|independent tickets)\b/.test(text);
  const stop = /\b(?:without merging|don['\u2019]?t merge|do not merge|no merg(?:e|ing)|stop before merging|for approval|hand (?:it|them) to me)\b/i.test(goal);
  if (queue && /\b(?:autopilot|autonomously|through implementation|verify|build)\b/.test(text)) {
    if (stop || /\bautopilot.stack\b/.test(text)) return 'autopilot-stack';
    if (/\b(?:merge|landing|autopilot.full)\b/.test(text)) return 'autopilot-full';
  }
  for (const [name, pattern] of intents) {
    if (pattern.test(text)) return name;
  }
  return rules.find((r) => r.patterns.some((re) => re.test(text)))?.name;
}
