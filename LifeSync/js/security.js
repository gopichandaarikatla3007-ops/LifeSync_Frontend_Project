/**
 * LifeSync Security & Vault Session Manager
 * Handles envelope encryption lifecycle, passphrase verification, auto-lock, and backup/restore.
 */

import {
  DATA_STORES,
  dbGet,
  dbGetAll,
  dbPut,
  dbPutMany,
  dbDelete,
  dbClearAllData,
  dbDestroyCompletely
} from './database.js';
import {
  KDF_ITERATIONS,
  SALT_BYTE_LENGTH,
  bytesToBase64,
  base64ToBytes,
  randomBytes,
  deriveKEK,
  generateDEK,
  wrapDEK,
  unwrapDEK,
  encryptRecord,
  decryptRecord,
  createEncryptedBackup,
  decryptEncryptedBackup
} from './encryption.js';

const VAULT_META_ID = 'vault_config';

let activeDEK = null;
let inactivityTimer = null;
let autoLockMinutes = 15;
let onLockCallback = null;

export function setOnLockHandler(fn) {
  onLockCallback = fn;
}

export function isUnlocked() {
  return activeDEK !== null;
}

export async function getVaultConfig() {
  return dbGet('metadata', VAULT_META_ID);
}

export async function isVaultInitialized() {
  const cfg = await getVaultConfig();
  return Boolean(cfg && cfg.wrappedKey && cfg.salt);
}

export function setAutoLockMinutes(minutes) {
  const num = Number(minutes);
  autoLockMinutes = Number.isFinite(num) && num >= 0 ? num : 15;
  resetInactivityTimer();
}

export function resetInactivityTimer() {
  if (inactivityTimer) {
    clearTimeout(inactivityTimer);
    inactivityTimer = null;
  }
  if (!isUnlocked() || autoLockMinutes <= 0) return;

  inactivityTimer = setTimeout(() => {
    lockVault('inactivity');
  }, autoLockMinutes * 60 * 1000);
}

export function initActivityListeners() {
  const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
  for (const evt of events) {
    window.addEventListener(evt, () => {
      if (isUnlocked()) resetInactivityTimer();
    }, { passive: true });
  }
}

export async function setupVault(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 8) {
    throw new Error('Passphrase must be at least 8 characters long.');
  }
  const existing = await getVaultConfig();
  if (existing) {
    throw new Error('Vault is already initialized.');
  }

  const salt = randomBytes(SALT_BYTE_LENGTH);
  const kek = await deriveKEK(passphrase, salt, KDF_ITERATIONS);
  const dek = await generateDEK();
  const wrapped = await wrapDEK(dek, kek);

  const metaRecord = {
    id: VAULT_META_ID,
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: KDF_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: wrapped.iv,
    wrappedKey: wrapped.wrappedKey,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  await dbPut('metadata', metaRecord);
  activeDEK = dek;
  resetInactivityTimer();
  return true;
}

export async function unlockVault(passphrase) {
  const cfg = await getVaultConfig();
  if (!cfg) {
    throw new Error('Vault is not initialized.');
  }
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new Error('Please enter your passphrase.');
  }

  const salt = base64ToBytes(cfg.salt);
  const kek = await deriveKEK(passphrase, salt, cfg.iterations || KDF_ITERATIONS);
  try {
    const dek = await unwrapDEK({ iv: cfg.iv, wrappedKey: cfg.wrappedKey }, kek);
    activeDEK = dek;
    resetInactivityTimer();
    return true;
  } catch {
    throw new Error('Incorrect passphrase. Unable to unlock vault.');
  }
}

export async function changePassphrase(currentPassphrase, newPassphrase) {
  if (!isUnlocked()) throw new Error('Vault must be unlocked.');
  if (typeof newPassphrase !== 'string' || newPassphrase.length < 8) {
    throw new Error('New passphrase must be at least 8 characters long.');
  }

  const cfg = await getVaultConfig();
  if (!cfg) throw new Error('Vault configuration missing.');

  const currentSalt = base64ToBytes(cfg.salt);
  const currentKek = await deriveKEK(currentPassphrase, currentSalt, cfg.iterations || KDF_ITERATIONS);

  let dekBytes;
  try {
    const subtle = crypto.subtle;
    const iv = base64ToBytes(cfg.iv);
    const wrappedBytes = base64ToBytes(cfg.wrappedKey);
    const aad = new TextEncoder().encode('lifesync:dek-wrap:v1');
    const rawBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      currentKek,
      wrappedBytes
    );
    dekBytes = new Uint8Array(rawBuf);
  } catch {
    throw new Error('Current passphrase is incorrect.');
  }

  try {
    const newSalt = randomBytes(SALT_BYTE_LENGTH);
    const newKek = await deriveKEK(newPassphrase, newSalt, KDF_ITERATIONS);
    const importedDek = await crypto.subtle.importKey(
      'raw',
      dekBytes,
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );
    const wrapped = await wrapDEK(importedDek, newKek);

    await dbPut('metadata', {
      ...cfg,
      iterations: KDF_ITERATIONS,
      salt: bytesToBase64(newSalt),
      iv: wrapped.iv,
      wrappedKey: wrapped.wrappedKey,
      updatedAt: new Date().toISOString()
    });
  } finally {
    dekBytes.fill(0);
  }
}

export function lockVault(reason = 'manual') {
  activeDEK = null;
  if (inactivityTimer) {
    clearTimeout(inactivityTimer);
    inactivityTimer = null;
  }
  if (typeof onLockCallback === 'function') {
    onLockCallback(reason);
  }
}

/* ---------------- Encrypted CRUD Operations ---------------- */

export async function saveEncryptedRecord(storeName, record) {
  if (!activeDEK) throw new Error('Vault is locked.');
  if (!record || !record.id) throw new Error('Record must have a valid id.');
  const envelope = await encryptRecord(activeDEK, storeName, record.id, record);
  await dbPut(storeName, envelope);
  return record;
}

export async function loadDecryptedStore(storeName) {
  if (!activeDEK) throw new Error('Vault is locked.');
  const envelopes = await dbGetAll(storeName);
  const results = [];
  for (const env of envelopes) {
    const plain = await decryptRecord(activeDEK, storeName, env);
    results.push(plain);
  }
  return results;
}

export async function deleteEncryptedRecord(storeName, id) {
  if (!activeDEK) throw new Error('Vault is locked.');
  await dbDelete(storeName, id);
}

/* ---------------- Backup & Restore ---------------- */

export async function exportAllDecryptedPayload() {
  if (!activeDEK) throw new Error('Vault is locked.');
  const data = {};
  for (const store of DATA_STORES) {
    data[store] = await loadDecryptedStore(store);
  }
  return {
    app: 'LifeSync',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    stores: data
  };
}

export async function exportEncryptedBackupArchive(backupPassphrase) {
  if (typeof backupPassphrase !== 'string' || backupPassphrase.length < 8) {
    throw new Error('Backup passphrase must be at least 8 characters.');
  }
  const payload = await exportAllDecryptedPayload();
  return createEncryptedBackup(backupPassphrase, payload);
}

export function validateBackupPayload(payload) {
  if (!payload || typeof payload !== 'object' || payload.app !== 'LifeSync' || !payload.stores) {
    throw new Error('Invalid LifeSync backup structure.');
  }
  for (const store of DATA_STORES) {
    const arr = payload.stores[store];
    if (arr !== undefined && !Array.isArray(arr)) {
      throw new Error(`Invalid store data for "${store}".`);
    }
    if (Array.isArray(arr)) {
      for (const item of arr) {
        if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id) {
          throw new Error(`Invalid record in "${store}": missing id.`);
        }
      }
    }
  }
  return true;
}

export async function restoreEncryptedBackupArchive(archiveObj, backupPassphrase, mode = 'merge') {
  if (!activeDEK) throw new Error('Vault must be unlocked to restore data.');
  const payload = await decryptEncryptedBackup(backupPassphrase, archiveObj);
  validateBackupPayload(payload);

  if (mode === 'replace') {
    for (const store of DATA_STORES) {
      const existing = await dbGetAll(store);
      for (const item of existing) {
        await dbDelete(store, item.id);
      }
    }
  }

  let importedCount = 0;
  for (const store of DATA_STORES) {
    const records = payload.stores[store] || [];
    if (records.length === 0) continue;

    const existingIds = new Set((await dbGetAll(store)).map(r => r.id));
    const envelopes = [];
    for (const rec of records) {
      if (mode === 'merge' && existingIds.has(rec.id)) {
        continue; // Do not silently overwrite existing records in merge mode
      }
      envelopes.push(await encryptRecord(activeDEK, store, rec.id, rec));
      importedCount++;
    }
    if (envelopes.length > 0) {
      await dbPutMany(store, envelopes);
    }
  }

  return importedCount;
}

export async function wipeAllVaultData() {
  lockVault('wipe');
  await dbClearAllData();
  await dbDestroyCompletely();
}
