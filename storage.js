// storage.js — shared data layer for DueList
// Loaded by both popup.js and background.js (as a classic script, no modules,
// since MV3 service workers and popup pages both support plain <script> includes).
//
// Why this file exists:
// chrome.storage.sync has a hard per-item ceiling of QUOTA_BYTES_PER_ITEM (8KB)
// and a total ceiling of QUOTA_BYTES (100KB). Storing the entire missions array
// under one key works fine for a handful of entries, then silently fails once
// the JSON blob crosses 8KB — Chrome just won't write it, with no thrown error
// in some code paths. This module chunks the array across multiple sync keys
// so the list can grow well past what a single-key design allows, while still
// keeping local storage as the always-reliable fallback.

const DueListStorage = (() => {
    const LOCAL_KEY = 'missions';
    const SYNC_INDEX_KEY = 'missions_index';
    const SYNC_CHUNK_PREFIX = 'missions_chunk_';
    const SYNC_CHUNK_SIZE = 15; // conservative — keeps each chunk well under 8KB per item

    function genId() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return crypto.randomUUID();
        }
        return 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
    }

    function chunkArray(arr, size) {
        const out = [];
        for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
        return out;
    }

    async function loadFromLocal() {
        const result = await chrome.storage.local.get([LOCAL_KEY]);
        return Array.isArray(result[LOCAL_KEY]) ? result[LOCAL_KEY] : [];
    }

    async function loadFromSync() {
        try {
            const indexResult = await chrome.storage.sync.get([SYNC_INDEX_KEY]);
            const chunkCount = indexResult[SYNC_INDEX_KEY];
            if (typeof chunkCount !== 'number' || chunkCount === 0) return null;

            const keys = [];
            for (let i = 0; i < chunkCount; i++) keys.push(SYNC_CHUNK_PREFIX + i);
            const chunksResult = await chrome.storage.sync.get(keys);

            let missions = [];
            for (let i = 0; i < chunkCount; i++) {
                const chunk = chunksResult[SYNC_CHUNK_PREFIX + i];
                if (Array.isArray(chunk)) missions = missions.concat(chunk);
            }
            return missions;
        } catch (e) {
            console.warn('DueList: sync read failed, falling back to local.', e);
            return null;
        }
    }

    async function saveToSync(missions) {
        try {
            const chunks = chunkArray(missions, SYNC_CHUNK_SIZE);

            const oldIndexResult = await chrome.storage.sync.get([SYNC_INDEX_KEY]);
            const oldChunkCount = oldIndexResult[SYNC_INDEX_KEY] || 0;

            const toSet = { [SYNC_INDEX_KEY]: chunks.length };
            chunks.forEach((chunk, i) => { toSet[SYNC_CHUNK_PREFIX + i] = chunk; });
            await chrome.storage.sync.set(toSet);

            if (oldChunkCount > chunks.length) {
                const toRemove = [];
                for (let i = chunks.length; i < oldChunkCount; i++) toRemove.push(SYNC_CHUNK_PREFIX + i);
                await chrome.storage.sync.remove(toRemove);
            }
            return true;
        } catch (e) {
            console.warn('DueList: sync write failed (likely quota). Data is still safe in local storage.', e);
            return false;
        }
    }

    function normalize(missions) {
        let changed = false;
        const seen = new Set();
        const out = missions.map((m) => {
            let id = m.id;
            if (!id || seen.has(id)) { id = genId(); changed = true; }
            seen.add(id);
            return { ...m, id };
        });
        return { missions: out, changed };
    }

    async function load() {
        let missions = await loadFromSync();
        if (missions === null) {
            missions = await loadFromLocal();
        } else {
            const local = await loadFromLocal();
            if (local.length > missions.length) missions = local;
        }

        const { missions: normalized, changed } = normalize(missions);
        if (changed) await save(normalized);
        return normalized;
    }

    async function save(missions) {
        await chrome.storage.local.set({ [LOCAL_KEY]: missions });
        await saveToSync(missions);
    }

    function createMission(fields) {
        return {
            id: genId(),
            title: fields.title,
            url: fields.url,
            deadline: fields.deadline || '',
            updateDate: fields.updateDate || '',
            appStatus: fields.appStatus || 'To Apply',
            status: fields.status || 'pending',
            notes: fields.notes || '',
            dateAdded: fields.dateAdded || new Date().toISOString()
        };
    }

    return { load, save, createMission, genId };
})();

if (typeof module !== 'undefined') module.exports = DueListStorage;
