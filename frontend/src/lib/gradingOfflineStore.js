const DB_NAME = 'fkams-grading-offline';
const STORE_NAME = 'pending-marks';
const DB_VERSION = 2;

function openDatabase() {
    return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) {
            reject(new Error('Offline mark storage is unavailable in this browser.'));
            return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const database = request.result;
            if (!database.objectStoreNames.contains(STORE_NAME)) {
                database.createObjectStore(STORE_NAME, { keyPath: 'requestId' });
            }
            const store = request.transaction.objectStore(STORE_NAME);
            if (!store.indexNames.contains('cellKey')) store.createIndex('cellKey', 'cellKey', { unique: true });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Unable to open offline mark storage.'));
    });
}

async function withStore(mode, operation) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, mode);
        const store = transaction.objectStore(STORE_NAME);
        let result;
        try {
            result = operation(store);
        } catch (error) {
            database.close();
            reject(error);
            return;
        }
        transaction.oncomplete = () => {
            database.close();
            resolve(result?.result);
        };
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error('Offline mark operation failed.'));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error('Offline mark operation was cancelled.'));
        };
    });
}

export async function savePendingMark(mark) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const cellKey = `${mark.studentId}:${mark.assessmentId}`;
        const request = store.index('cellKey').openCursor(cellKey);
        request.onsuccess = () => {
            const cursor = request.result;
            if (cursor) cursor.delete();
            store.put({ ...mark, cellKey });
        };
        transaction.oncomplete = () => {
            database.close();
            resolve();
        };
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error('Unable to queue the mark for synchronization.'));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error('Unable to queue the mark for synchronization.'));
        };
    });
}

export async function removePendingMark(requestId) {
    return withStore('readwrite', (store) => store.delete(requestId));
}

export async function listPendingMarks() {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readonly');
        const request = transaction.objectStore(STORE_NAME).getAll();
        request.onsuccess = () => {
            database.close();
            resolve(request.result);
        };
        request.onerror = () => {
            database.close();
            reject(request.error || new Error('Unable to read queued marks.'));
        };
    });
}
