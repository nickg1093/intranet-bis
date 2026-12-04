/**
 * Archivio persistente cifrato su un branch GitHub privato.
 * Il repository conserva soltanto blob AES-256-GCM: token e chiave restano
 * nei segreti d'ambiente del runtime e non vengono mai scritti su disco.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { mkdir, readFile, rename, rm, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { getDataEncryptionKey } from '../config/master-key.js';

const API = 'https://api.github.com';
const API_VERSION = '2022-11-28';
const BRANCH = 'intranet-encrypted-data';
const FILE_PATH = 'state/database.enc';
const MAGIC = Buffer.from('BISENC01');
const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024;
const MAX_DATABASE_BYTES = 64 * 1024 * 1024;

function readKey() {
  return getDataEncryptionKey();
}

function credentials() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_DATA_REPO;
  if (!token || !repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error('Configurare GITHUB_TOKEN e GITHUB_DATA_REPO (proprietario/repository).');
  }
  return { token, repo };
}

export function encodeArchive(sqliteBytes) {
  if (sqliteBytes.length > MAX_DATABASE_BYTES) throw new Error('Database oltre il limite di sicurezza di 64 MB.');
  const compressed = gzipSync(sqliteBytes, { level: 9 });
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', readKey(), nonce);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const archive = Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), ciphertext]);
  if (archive.length > MAX_ARCHIVE_BYTES) {
    throw new Error(`Archivio cifrato troppo grande (${archive.length} byte; massimo ${MAX_ARCHIVE_BYTES}).`);
  }
  return archive;
}

export function decodeArchive(archive) {
  if (archive.length < 36 || !archive.subarray(0, 8).equals(MAGIC)) {
    throw new Error('Formato dell’archivio GitHub non riconosciuto.');
  }
  const nonce = archive.subarray(8, 20);
  const tag = archive.subarray(20, 36);
  const decipher = createDecipheriv('aes-256-gcm', readKey(), nonce);
  decipher.setAuthTag(tag);
  return gunzipSync(Buffer.concat([decipher.update(archive.subarray(36)), decipher.final()]), { maxOutputLength:MAX_DATABASE_BYTES });
}

export function isGitHubStoreConfigured() {
  return Boolean(process.env.GITHUB_TOKEN && process.env.DATA_ENCRYPTION_KEY && process.env.GITHUB_DATA_REPO);
}

export function createGitHubStore() {
  const { token, repo } = credentials();
  readKey();
  const base = `/repos/${repo}`;
  let contentSha = null;
  let versionKnown = false;
  let branchReady = false;
  let queue = Promise.resolve();

  async function request(endpoint, { method = 'GET', body, accept = 'application/vnd.github+json', allow404 = false } = {}) {
    let response;
    for (let attempt = 0; attempt < 4; attempt++) {
      response = await fetch(`${API}${endpoint}`, {
        method,
        headers: {
          Accept: accept,
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': API_VERSION,
          'Content-Type': 'application/json',
          'User-Agent': 'intranet-imbarcazioni'
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000)
      });
      if (response.ok || (allow404 && response.status === 404)) break;
      if (![429, 502, 503, 504].includes(response.status) || attempt === 3) break;
      await new Promise(resolve => setTimeout(resolve, 400 * (2 ** attempt)));
    }
    if (allow404 && response.status === 404) return null;
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 400);
      const error = new Error(`GitHub API ${method} ${endpoint} ha risposto ${response.status}: ${detail}`);
      error.status = response.status;
      throw error;
    }
    if (response.status === 204) return null;
    return response.json();
  }

  async function ensureBranch() {
    if (branchReady) return;
    const existing = await request(`${base}/git/ref/heads/${BRANCH}`, { allow404: true });
    if (existing) {
      branchReady = true;
      return;
    }
    const repository = await request(base);
    const defaultRef = await request(`${base}/git/ref/heads/${encodeURIComponent(repository.default_branch)}`);
    await request(`${base}/git/refs`, {
      method: 'POST',
      body: { ref: `refs/heads/${BRANCH}`, sha: defaultRef.object.sha }
    });
    branchReady = true;
  }

  async function getCurrentFile({ restoring = false } = {}) {
    const metadata = await request(`${base}/contents/${FILE_PATH}?ref=${encodeURIComponent(BRANCH)}`, { allow404: true });
    if (restoring) { contentSha=metadata?.sha || null;versionKnown=true; }
    if (!metadata) {
      return null;
    }
    if (metadata.size > MAX_ARCHIVE_BYTES) throw new Error('Archivio remoto oltre il limite di sicurezza.');
    // Git Blob API evita i limiti di risposta dell'endpoint Contents sui file >1 MB.
    const blob = await request(`${base}/git/blobs/${metadata.sha}`);
    return Buffer.from(blob.content, 'base64');
  }

  async function restore(databasePath) {
    await ensureBranch();
    const archive = await getCurrentFile({ restoring:true });
    if (!archive) return false;
    const sqliteBytes = decodeArchive(archive);
    await mkdir(path.dirname(databasePath), { recursive: true });
    const temporary = `${databasePath}.restore-${randomBytes(6).toString('hex')}`;
    await writeFile(temporary, sqliteBytes, { mode: 0o600 });
    await rm(`${databasePath}-wal`, { force: true });
    await rm(`${databasePath}-shm`, { force: true });
    await rename(temporary, databasePath);
    return true;
  }

  async function writeArchive(archive) {
    await ensureBranch();
    // Il blob letto al ripristino è la base di confronto. Non adottare
    // silenziosamente uno SHA nuovo: il DB locale potrebbe essere più vecchio.
    const current = await request(`${base}/contents/${FILE_PATH}?ref=${encodeURIComponent(BRANCH)}`, { allow404: true });
    const remoteSha=current?.sha || null;
    if (versionKnown && contentSha !== remoteSha) {
      const conflict=new Error('Archivio remoto modificato da un’altra istanza. Scrittura sospesa: ripristinare la versione corrente prima di riprovare.');
      conflict.status=409;throw conflict;
    }
    if (!versionKnown) { contentSha=remoteSha;versionKnown=true; }
    const payload = {
      message: 'Aggiorna archivio cifrato intranet',
      content: archive.toString('base64'),
      branch: BRANCH,
      ...(contentSha ? { sha: contentSha } : {})
    };
    try {
      const saved = await request(`${base}/contents/${FILE_PATH}`, { method: 'PUT', body: payload });
      contentSha = saved.content?.sha || null;
    } catch (error) {
      // Non adottare lo SHA concorrente dopo un conflitto: un riavvio deve
      // ripristinare la versione corrente prima di poter salvare di nuovo.
      throw error;
    }
  }

  async function persistDatabase(database, getDirtyVersion, persisted, markPersisted, databasePath) {
    const operation = queue.then(async () => {
      while (getDirtyVersion() > persisted.current) {
        const version = getDirtyVersion();
        const tempPath = `${databasePath}.snapshot-${randomBytes(6).toString('hex')}`;
        try {
          await database.backup(tempPath);
          if ((await stat(tempPath)).size > MAX_DATABASE_BYTES) throw new Error('Snapshot SQLite oltre il limite di sicurezza di 64 MB.');
          const bytes = await readFile(tempPath);
          await writeArchive(encodeArchive(bytes));
          const jobs = database.prepare("SELECT id FROM privacy_erasure_jobs WHERE state='pending'").all();
          if(jobs.length) {
            // Autorizzato dal titolare: mantiene lo snapshot corrente ma stacca
            // la storia del SOLO ramo dati. Gli oggetti remoti non sono GC API.
            await detachManagedHistory();
            for(const job of jobs) database.prepare("UPDATE privacy_erasure_jobs SET state='provider_cleanup_required',updated_at=CURRENT_TIMESTAMP WHERE id=?").run(job.id);
            await rm(tempPath,{force:true});
            await database.backup(tempPath);
            await writeArchive(encodeArchive(await readFile(tempPath)));
          }
          markPersisted(version);
        } finally {
          await rm(tempPath, { force: true });
          await rm(`${tempPath}-wal`, { force: true });
          await rm(`${tempPath}-shm`, { force: true });
        }
      }
    });
    queue = operation.catch(() => {});
    return operation;
  }

  async function detachManagedHistory() {
    const ref = await request(`${base}/git/ref/heads/${BRANCH}`);
    const head = await request(`${base}/git/commits/${ref.object.sha}`);
    const root = await request(`${base}/git/commits`,{method:'POST',body:{
      message:'Archivio corrente dopo richiesta privacy; storia gestita distaccata',tree:head.tree.sha,parents:[]
    }});
    const check = await request(`${base}/git/ref/heads/${BRANCH}`);
    if(check.object.sha!==ref.object.sha) throw new Error('Archivio modificato durante bonifica: riprovare.');
    await request(`${base}/git/refs/heads/${BRANCH}`,{method:'PATCH',body:{sha:root.sha,force:true}});
    const verify = await request(`${base}/git/ref/heads/${BRANCH}`);
    if(verify.object.sha!==root.sha)throw new Error('Bonifica del ramo dati non confermata.');
    // Il cambio della sola cronologia non cambia il blob dello snapshot.
  }

  return { restore, persistDatabase, getEncryptedArchive: getCurrentFile };
}




