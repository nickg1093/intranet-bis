import { createHash } from 'node:crypto';

// Only a substantive purpose change invalidates a choice. Document layout,
// links, branding and publication dates remain attached to the evidence.
export function substantivePolicy(policy) {
  return { version: policy.version, kind: policy.kind, text: policy.text };
}
export function substantiveHash(policy) {
  return createHash('sha256').update(JSON.stringify(substantivePolicy(policy))).digest('hex');
}
export function compatibleChoice(event, policy) {
  if (!event) return null;
  // A denial/revocation is never bypassed by looking for an older acceptance.
  if (event.choice !== 'accept') return event;
  if (event.policy_hash === substantiveHash(policy)) return event;
  try {
    const previous = JSON.parse(event.policy_text);
    // Legacy versions were overwritten with the notice date. Recognize only
    // the exact purpose text and kind, without modifying historical proofs.
    const legacy = previous.notice_hash && previous.version === previous.notice_version;
    if (previous.kind === policy.kind && previous.text === policy.text &&
        (previous.version === policy.version || (legacy && policy.version === '2026-11-19.1'))) return event;
  } catch { /* Missing/corrupt evidence requires a new purpose-specific choice. */ }
  return null;
}
