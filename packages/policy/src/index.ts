// The permission layer: decides, for every tool call, whether it runs, asks or is blocked.
export {
  createPolicyGate,
  type AssessingPolicyGate,
  type PolicyAssessment,
  type PolicyGateOptions,
} from './gate.js'
export { OUTSIDE_READ_LINE, type FileToolSpec } from './file-call.js'
export { classifyUrlCall, MAX_ENCODED_RUN, MAX_URL_PART_CHARS } from './url-call.js'
export { classifyShell, type ShellAssessment } from './classify-shell.js'
export { type CommandContext } from './commands/args.js'
export { parseShell, type ParseOptions } from './shell/parse.js'
export {
  DYNAMIC,
  type ParsedShell,
  type Redirect,
  type SimpleCommand,
  type Word,
} from './shell/types.js'
export {
  createPathPolicy,
  type Located,
  type PathPolicy,
  type PathPolicyOptions,
  type ProtectedPathSpec,
  type Zone,
} from './paths.js'
export { type Env } from './expand.js'
export {
  NO_RULES,
  RuleLayersSchema,
  RuleSchema,
  applyRules,
  parseRuleLayers,
  ruleMatches,
  type Rule,
  type RuleLayer,
  type RuleLayers,
  type RuleOutcome,
  type RuleSubject,
} from './rules.js'
export { explain, type Explainable } from './explain.js'
export { maxTier, type Effect, type EffectKind, type Finding, type Part } from './risk.js'
export { parseVerdictText, type ParseVerdictInput, type VerdictParse } from './verdict/index.js'
export { applyMode, CALL_CATEGORIES, modesThatRun, type CallCategory } from './mode/apply.js'
export { classifyCall, type Classified } from './mode/categories.js'
export { withPermissionMode, type CallAssessor } from './mode/with-mode.js'
