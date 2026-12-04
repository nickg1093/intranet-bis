/** Regola comune a registrazione e cambio password; il login accetta anche le password esistenti. */
export const PASSWORD_HINT = 'Da 8 a 128 caratteri, con almeno una lettera maiuscola e un carattere speciale.';

export function passwordPolicyError(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128 ||
      !/\p{Lu}/u.test(password) || !/[^\p{L}\p{N}\s]/u.test(password)) {
    return `La password deve contenere ${PASSWORD_HINT[0].toLowerCase()}${PASSWORD_HINT.slice(1)}`;
  }
  return null;
}
