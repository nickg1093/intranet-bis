import { createHmac } from 'node:crypto';
import { getDataEncryptionKey } from './master-key.js';

/**
 * In produzione deriviamo il segreto JWT con separazione di dominio dalla
 * chiave principale, così la piattaforma richiede solo token GitHub + chiave.
 */
export function getJwtSecret() {
  if (process.env.INTRANET_STAGING_EPHEMERAL === 'true') {
    const secret = process.env.STAGING_JWT_SECRET || '';
    if (secret.length < 32) throw new Error('STAGING_JWT_SECRET deve contenere almeno 32 caratteri');
    return secret;
  }
  if (process.env.NODE_ENV === 'production') {
    return createHmac('sha256', getDataEncryptionKey())
      .update('intranet-bis/jwt-signing/v1')
      .digest('hex');
  }
  return process.env.JWT_SECRET || 'solo-sviluppo-locale-non-usare-online';
}
