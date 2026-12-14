/**
 * LifeSync Cryptographic Engine (Web Crypto API)
 * Envelope Encryption: PBKDF2 (SHA-256) -> KEK -> wraps random 256-bit DEK.
 * All records encrypted with AES-256-GCM + unique 96-bit random IV + AAD.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export const KDF_ITERATIONS = 310000;
export const KEY_LENGTH_BITS = 256;
export const IV_BYTE_LENGTH = 12;
export const SALT_BYTE_LENGTH = 16;

function getCrypto() {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  return c;
}

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function randomBytes(length) {
  const bytes = new Uint8Array(length);
  getCrypto().getRandomValues(bytes);
  return bytes;
}

export async function deriveKEK(passphrase, saltBytes, iterations = KDF_ITERATIONS) {
  if (typeof passphrase !== 'string' || passphrase.length < 1) {
    throw new Error('Passphrase is required.');
  }
  const subtle = getCrypto().subtle;
  const baseKey = await subtle.importKey(
    'raw',
    textEncoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: KEY_LENGTH_BITS },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function generateDEK() {
  const subtle = getCrypto().subtle;
  return subtle.generateKey(
    { name: 'AES-GCM', length: KEY_LENGTH_BITS },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function wrapDEK(dekKey, kekKey) {
  const subtle = getCrypto().subtle;
  const rawDek = new Uint8Array(await subtle.exportKey('raw', dekKey));
  const iv = randomBytes(IV_BYTE_LENGTH);
  const aad = textEncoder.encode('lifesync:dek-wrap:v1');

  const wrapped = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    kekKey,
    rawDek
  );
  rawDek.fill(0);

  return {
    iv: bytesToBase64(iv),
    wrappedKey: bytesToBase64(new Uint8Array(wrapped))
  };
}

export async function unwrapDEK(wrappedBundle, kekKey) {
  const subtle = getCrypto().subtle;
  const iv = base64ToBytes(wrappedBundle.iv);
  const wrappedBytes = base64ToBytes(wrappedBundle.wrappedKey);
  const aad = textEncoder.encode('lifesync:dek-wrap:v1');

  const rawDekBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    kekKey,
    wrappedBytes
  );

  const rawDek = new Uint8Array(rawDekBuf);
  try {
    return await subtle.importKey(
      'raw',
      rawDek,
      { name: 'AES-GCM', length: KEY_LENGTH_BITS },
      false,
      ['encrypt', 'decrypt']
    );
  } finally {
    rawDek.fill(0);
  }
}

export function buildRecordAAD(storeName, recordId) {
  return textEncoder.encode(`lifesync:${storeName}:${recordId}:v1`);
}

export async function encryptRecord(dekKey, storeName, recordId, plaintextObj) {
  if (!dekKey) throw new Error('Vault is locked.');
  const subtle = getCrypto().subtle;
  const iv = randomBytes(IV_BYTE_LENGTH);
  const aad = buildRecordAAD(storeName, recordId);
  const encoded = textEncoder.encode(JSON.stringify(plaintextObj));

  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    dekKey,
    encoded
  );

  return {
    id: recordId,
    v: 1,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ciphertext))
  };
}

export async function decryptRecord(dekKey, storeName, encryptedEnvelope) {
  if (!dekKey) throw new Error('Vault is locked.');
  if (!encryptedEnvelope || !encryptedEnvelope.id || !encryptedEnvelope.iv || !encryptedEnvelope.ct) {
    throw new Error('Invalid encrypted record envelope.');
  }
  const subtle = getCrypto().subtle;
  const iv = base64ToBytes(encryptedEnvelope.iv);
  const ct = base64ToBytes(encryptedEnvelope.ct);
  const aad = buildRecordAAD(storeName, encryptedEnvelope.id);

  const plaintextBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    dekKey,
    ct
  );

  return JSON.parse(textDecoder.decode(plaintextBuf));
}

/* ---------------- Encrypted Backup Archive ---------------- */

export async function createEncryptedBackup(passphrase, payloadObj) {
  const salt = randomBytes(SALT_BYTE_LENGTH);
  const iv = randomBytes(IV_BYTE_LENGTH);
  const kek = await deriveKEK(passphrase, salt, KDF_ITERATIONS);
  const subtle = getCrypto().subtle;
  const aad = textEncoder.encode('lifesync:backup:v1');
  const encoded = textEncoder.encode(JSON.stringify(payloadObj));

  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    kek,
    encoded
  );

  return {
    format: 'lifesync-encrypted-backup',
    version: 1,
    createdAt: new Date().toISOString(),
    kdf: {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations: KDF_ITERATIONS,
      salt: bytesToBase64(salt)
    },
    cipher: {
      name: 'AES-GCM',
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(ct))
    }
  };
}

export async function decryptEncryptedBackup(passphrase, archive) {
  if (!archive || archive.format !== 'lifesync-encrypted-backup' || archive.version !== 1) {
    throw new Error('Unsupported or invalid LifeSync backup file.');
  }
  const { kdf, cipher } = archive;
  if (!kdf?.salt || !kdf?.iterations || !cipher?.iv || !cipher?.ct) {
    throw new Error('Corrupted backup header.');
  }

  const salt = base64ToBytes(kdf.salt);
  const iv = base64ToBytes(cipher.iv);
  const ct = base64ToBytes(cipher.ct);
  const kek = await deriveKEK(passphrase, salt, kdf.iterations);
  const subtle = getCrypto().subtle;
  const aad = textEncoder.encode('lifesync:backup:v1');

  const ptBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    kek,
    ct
  );

  return JSON.parse(textDecoder.decode(ptBuf));
}
