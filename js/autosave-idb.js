/**
 * js/autosave-idb.js
 * Autosave silencioso en IndexedDB (ra_autosave_db) cada 60 segundos
 * usando window.exportRAProjectData() si existe. Expone window.RAAutosave.
 */
(function () {
    'use strict';

    var DB_NAME = 'ra_autosave_db';
    var DB_VERSION = 1;
    var STORE_NAME = 'snapshots';
    var SNAPSHOT_KEY = 'latest';
    var CONFIG_KEY = 'ra_autosave_config_v1';
    var DEFAULT_INTERVAL_MS = 60000;

    var _timerId = null;

    function getConfig() {
        var def = { enabled: true, intervalMs: DEFAULT_INTERVAL_MS };
        try {
            if (typeof localStorage !== 'undefined') {
                var raw = localStorage.getItem(CONFIG_KEY);
                if (raw) {
                    var parsed = JSON.parse(raw);
                    if (parsed && typeof parsed === 'object') {
                        def.enabled = parsed.enabled !== false;
                        var ms = Number(parsed.intervalMs);
                        if (isFinite(ms) && ms >= 15000 && ms <= 1800000) {
                            def.intervalMs = ms;
                        }
                    }
                }
            }
        } catch (_) {}
        return def;
    }

    function setConfig(nextCfg) {
        var cur = getConfig();
        var merged = {
            enabled: (nextCfg && typeof nextCfg.enabled === 'boolean') ? nextCfg.enabled : cur.enabled,
            intervalMs: (nextCfg && typeof nextCfg.intervalMs === 'number' && isFinite(nextCfg.intervalMs) && nextCfg.intervalMs >= 15000)
                ? nextCfg.intervalMs
                : cur.intervalMs
        };
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(CONFIG_KEY, JSON.stringify(merged));
            }
        } catch (_) {}
        stop();
        if (merged.enabled) start();
        return merged;
    }

    function _hasProjectContent(data) {
        if (!data || typeof data !== 'object') return false;
        var polys = (data.workingPlane && Array.isArray(data.workingPlane.polylines) && data.workingPlane.polylines.length)
            || (Array.isArray(data.polylines) && data.polylines.length) || 0;
        var obs = Array.isArray(data.obstacles) ? data.obstacles.length : 0;
        var blds = Array.isArray(data.buildings) ? data.buildings.length : 0;
        var wt = Array.isArray(data.windTurbines) ? data.windTurbines.length : 0;
        return (polys + obs + blds + wt) > 0;
    }

    function openDB() {
        return new Promise(function (resolve, reject) {
            if (typeof indexedDB === 'undefined') {
                reject(new Error('IndexedDB no disponible'));
                return;
            }
            var req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = function (e) {
                var db = e.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            };
            req.onsuccess = function (e) {
                resolve(e.target.result);
            };
            req.onerror = function (e) {
                reject(e.target.error || new Error('Error abriendo IndexedDB'));
            };
        });
    }

    function saveSnapshot(force) {
        if (typeof window !== 'undefined' && window._raImportInProgress) {
            return Promise.resolve(false);
        }
        var exporter = (typeof window !== 'undefined' && typeof window.raExportProjectData === 'function')
            ? window.raExportProjectData
            : ((typeof window !== 'undefined' && typeof window.exportRAProjectData === 'function') ? window.exportRAProjectData : null);
        if (!exporter) {
            return Promise.resolve(false);
        }
        var data;
        try {
            data = exporter();
        } catch (err) {
            return Promise.resolve(false);
        }
        if (!data || (!force && !_hasProjectContent(data))) return Promise.resolve(false);

        return openDB().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(STORE_NAME, 'readwrite');
                var store = tx.objectStore(STORE_NAME);
                store.put({
                    id: SNAPSHOT_KEY,
                    timestamp: Date.now(),
                    projectName: (data.metadata && (data.metadata.fileName || data.metadata.name)) || 'Proyecto_Solar',
                    payload: data
                });
                tx.oncomplete = function () {
                    db.close();
                    resolve(true);
                };
                tx.onerror = function (e) {
                    db.close();
                    reject(e.target.error);
                };
            });
        }).catch(function () {
            return false;
        });
    }

    function loadSnapshot() {
        return openDB().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(STORE_NAME, 'readonly');
                var store = tx.objectStore(STORE_NAME);
                var req = store.get(SNAPSHOT_KEY);
                req.onsuccess = function (e) {
                    db.close();
                    resolve(e.target.result || null);
                };
                req.onerror = function (e) {
                    db.close();
                    reject(e.target.error);
                };
            });
        }).catch(function () {
            return null;
        });
    }

    function clearSnapshot() {
        return openDB().then(function (db) {
            return new Promise(function (resolve, reject) {
                var tx = db.transaction(STORE_NAME, 'readwrite');
                var store = tx.objectStore(STORE_NAME);
                store.delete(SNAPSHOT_KEY);
                tx.oncomplete = function () {
                    db.close();
                    resolve(true);
                };
                tx.onerror = function (e) {
                    db.close();
                    reject(e.target.error);
                };
            });
        }).catch(function () {
            return false;
        });
    }

    function restoreLatest() {
        return loadSnapshot().then(function (snap) {
            if (!snap || !snap.payload) return false;
            if (typeof window !== 'undefined' && typeof window.raImportProjectData === 'function') {
                window.raImportProjectData(snap.payload);
                return true;
            }
            return false;
        });
    }

    function start() {
        if (_timerId !== null) return;
        var cfg = getConfig();
        if (!cfg.enabled) return;
        _timerId = setInterval(function () {
            if (typeof document !== 'undefined' && document.hidden) return;
            saveSnapshot(false);
        }, cfg.intervalMs);
    }

    function stop() {
        if (_timerId !== null) {
            clearInterval(_timerId);
            _timerId = null;
        }
    }

    if (typeof window !== 'undefined') {
        window.RAAutosave = {
            getConfig: getConfig,
            setConfig: setConfig,
            saveSnapshot: saveSnapshot,
            loadSnapshot: loadSnapshot,
            clearSnapshot: clearSnapshot,
            restoreLatest: restoreLatest,
            start: start,
            stop: stop
        };
        if (typeof document !== 'undefined' && document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', start);
        } else {
            start();
        }
    }
})();
