const NOME_BANCO_SESSAO = 'PericiaBancadaDB';
const NOME_STORE_AMOSTRA = 'amostraAtiva';

function abrirBancoAmostra() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(NOME_BANCO_SESSAO, 1);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(NOME_STORE_AMOSTRA)) {
        db.createObjectStore(NOME_STORE_AMOSTRA);
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function salvarAmostraSessao(registro) {
  const db = await abrirBancoAmostra();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(NOME_STORE_AMOSTRA, 'readwrite');
    tx.objectStore(NOME_STORE_AMOSTRA).put(registro, 'atual');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function carregarAmostraSessao() {
  const db = await abrirBancoAmostra();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(NOME_STORE_AMOSTRA, 'readonly');
    const req = tx.objectStore(NOME_STORE_AMOSTRA).get('atual');
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function removerAmostraSessao() {
  const db = await abrirBancoAmostra();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(NOME_STORE_AMOSTRA, 'readwrite');
    tx.objectStore(NOME_STORE_AMOSTRA).delete('atual');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
