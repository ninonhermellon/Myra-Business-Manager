const DB_NAME = 'MyraOfflineDB';
const STORE_NAME = 'pending_operations';

export async function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function queueOperation(operation) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.add({ ...operation, timestamp: Date.now(), status: 'pending' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function syncPendingOperations(supabaseClient) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    
    req.onsuccess = async () => {
      const operations = req.result;
      const results = [];
      for (const op of operations) {
        try {
          if (op.type === 'stock_movement') {
            const { error } = await supabaseClient.from('stock_movements').insert(op.payload);
            if (error) throw error;
          }
          // Vous pourrez ajouter d'autres types ici (ex: 'sale', 'expense')
          
          store.delete(op.id);
          results.push({ id: op.id, status: 'success' });
        } catch (err) {
          results.push({ id: op.id, status: 'failed', error: err.message });
        }
      }
      resolve(results);
    };
    req.onerror = () => reject(req.error);
  });
}
