const DB_NAME = 'SkiLabAlpineDB';
const DB_VERSION = 1;
const STORE_RUNS = 'runs';
const STORE_META = 'meta';

export const DEFAULT_SETTINGS = {
  defaultLevel: 'parallel',
  defaultAngle: 'auto',
  autoSpeak: false,
  aiEnabled: false,
  aiPreset: 'qwen',
  aiEndpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
  aiModel: 'qwen-vl-plus',
  aiApiKey: ''
};

let dbPromise = null;
let persistentStorageGranted = false;

export function isPersistentStorageGranted() {
  return persistentStorageGranted;
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      persistentStorageGranted = await navigator.storage.persist();
      return persistentStorageGranted;
    }
  } catch {}
  return false;
}

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_RUNS)) {
        const store = db.createObjectStore(STORE_RUNS, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idbGetAll(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(storeName, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(storeName, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadSettings() {
  try {
    const row = await idbGet(STORE_META, 'settings');
    return { ...DEFAULT_SETTINGS, ...(row?.value || {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(partial) {
  const cur = await loadSettings();
  const next = { ...cur, ...partial };
  await idbPut(STORE_META, { key: 'settings', value: next });
  return next;
}

export async function loadRuns() {
  try {
    const all = await idbGetAll(STORE_RUNS);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function saveRun(record) {
  const serializable = { ...record };
  delete serializable.playableUrl;
  delete serializable.ownsBlobUrl;
  await idbPut(STORE_RUNS, serializable);
  return serializable;
}

export async function deleteRun(id) {
  await idbDelete(STORE_RUNS, id);
}

export async function clearAllRuns() {
  const all = await loadRuns();
  for (const r of all) {
    await idbDelete(STORE_RUNS, r.id);
  }
}

export async function exportBackupData() {
  const runs = await loadRuns();
  const settings = await loadSettings();
  return {
    app: 'ski-lab',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: { ...settings, aiApiKey: '' },
    runs
  };
}

export async function importBackupData(json) {
  if (!json || !Array.isArray(json.runs)) {
    throw new Error('备份文件格式不对，请选择 SkiLab 导出的 .json 文件');
  }
  let count = 0;
  for (const r of json.runs) {
    if (r && r.id && r.metrics) {
      await saveRun(r);
      count++;
    }
  }
  if (json.settings && typeof json.settings === 'object') {
    await saveSettings(json.settings);
  }
  return count;
}

/**
 * Optional Mainland China Direct Vision LLM enhancement (Qwen-VL / GLM-4V / Doubao / Ollama).
 * Sends Turn Initiation (T2) + Apex Load (T3) stills + measured skeletal angles for extra coaching nuance.
 */
export async function enhanceWithChinaVisionAI(record, settings, levelName, angleLabel) {
  if (!settings.aiEnabled || !settings.aiEndpoint || !settings.aiModel) return null;
  const isLocal = settings.aiEndpoint.includes('127.0.0.1') || settings.aiEndpoint.includes('localhost');
  if (!isLocal && !settings.aiApiKey) return null;

  try {
    const m = record.metrics;
    const r = record.rawStats;
    const content = [
      {
        type: 'text',
        text: `你是面向年轻滑雪爱好者的专业双板高山滑雪教练（表达直接干练、说人话、懂雪道实操）。学员处于「${levelName}」阶段，拍摄视角「${angleLabel}」：综合${m.total}分，重心转移${m.comTransfer}分，腿部施压${m.legPressure}分（外腿膝角${r.apexOutsideKneeDeg}°/内腿膝角${r.apexInsideKneeDeg}°），顶胯反弓${m.hipAngulation}分（反弓角${r.hipAngulationDeg}°），上下身分离${m.separation}分（肩倾${r.shoulderTiltDeg}°），双腿平行${m.parallelStance}分（膝踝比${r.kneeAnkleRatio}），手位稳定${m.handsBalance}分。附图为入弯与弯中施压峰值帧。请仅返回严格 JSON（不要 markdown）：{"verdictHeadline":"一句30字内干练总评","cue":"一句26字内上雪好记的动作口令","drillDetail":"60字内雪道上可立刻上手的3分钟练习"}`
      }
    ];
    if (record.heroEntryUrl) content.push({ type: 'image_url', image_url: { url: record.heroEntryUrl } });
    if (record.heroApexUrl) content.push({ type: 'image_url', image_url: { url: record.heroApexUrl } });

    const headers = { 'Content-Type': 'application/json' };
    if (settings.aiApiKey) headers.Authorization = `Bearer ${settings.aiApiKey}`;
    const res = await fetch(settings.aiEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: settings.aiModel, temperature: 0.35, messages: [{ role: 'user', content }] })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content || '';
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]);
    if (!parsed.verdictHeadline) return null;
    return parsed;
  } catch {
    return null;
  }
}
