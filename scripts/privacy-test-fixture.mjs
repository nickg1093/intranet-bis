// Fixture esplicita: usata esclusivamente dai test con database temporaneo.
import { policies, policyHash } from '../src/services/privacy.js';
export function grantFixturePrivacy(db) {
  for (const user of db.prepare('SELECT id FROM users').all()) for(const [key,policy] of Object.entries(policies))
    db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES (?,?,?,?,?,?)')
      .run(user.id,key,'accept',policy.version,policyHash(key),JSON.stringify(policy));
}
