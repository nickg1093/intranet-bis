/** Chiave principale Base64 canonica da 32 byte (AES-256). */
export function getDataEncryptionKey() {
  const encoded = process.env.DATA_ENCRYPTION_KEY || '';
  if (!/^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
    throw new Error('DATA_ENCRYPTION_KEY deve essere Base64 canonica di 32 byte.');
  }
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) {
    throw new Error('DATA_ENCRYPTION_KEY non valida.');
  }
  return key;
}
