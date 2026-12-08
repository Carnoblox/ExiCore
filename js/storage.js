/* ==========================================================================
   ExiCore · js/storage.js
   Persistência da amostra ativa entre as telas, em IndexedDB.
   Guarda os bytes crus para não pedir o arquivo de novo a cada página.
   ========================================================================== */

const NOME_BANCO_SESSAO = 'PericiaBancadaDB';
const NOME_STORE_AMOSTRA = 'amostraAtiva';

/* Reserva em memória para quando o IndexedDB está bloqueado */
let amostraEmMemoria = null;

function abrirBancoAmostra() {
  return new Promise(function (resolve, reject) {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB indisponível neste navegador'));
      return;
    }

    let requisicao;

    try {
      requisicao = indexedDB.open(NOME_BANCO_SESSAO, 1);
    } catch (erro) {
      reject(erro);
      return;
    }

    requisicao.onupgradeneeded = function (event) {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(NOME_STORE_AMOSTRA)) {
        db.createObjectStore(NOME_STORE_AMOSTRA);
      }
    };

    requisicao.onsuccess = function () {
      resolve(requisicao.result);
    };

    requisicao.onerror = function () {
      reject(requisicao.error || new Error('Falha ao abrir o banco da sessão'));
    };
  });
}

async function salvarAmostraSessao(registro) {
  amostraEmMemoria = registro;

  try {
    const db = await abrirBancoAmostra();

    return await new Promise(function (resolve, reject) {
      const tx = db.transaction(NOME_STORE_AMOSTRA, 'readwrite');
      tx.objectStore(NOME_STORE_AMOSTRA).put(registro, 'atual');
      tx.oncomplete = function () {
        resolve(true);
      };
      tx.onerror = function () {
        reject(tx.error);
      };
    });
  } catch (erro) {
    /* Sem IndexedDB a sessão continua válida enquanto a aba estiver aberta */
    return false;
  }
}

async function carregarAmostraSessao() {
  try {
    const db = await abrirBancoAmostra();

    const registro = await new Promise(function (resolve, reject) {
      const tx = db.transaction(NOME_STORE_AMOSTRA, 'readonly');
      const requisicao = tx.objectStore(NOME_STORE_AMOSTRA).get('atual');
      requisicao.onsuccess = function () {
        resolve(requisicao.result || null);
      };
      requisicao.onerror = function () {
        reject(requisicao.error);
      };
    });

    return registro || amostraEmMemoria;
  } catch (erro) {
    return amostraEmMemoria;
  }
}

async function removerAmostraSessao() {
  amostraEmMemoria = null;

  try {
    const db = await abrirBancoAmostra();

    await new Promise(function (resolve, reject) {
      const tx = db.transaction(NOME_STORE_AMOSTRA, 'readwrite');
      tx.objectStore(NOME_STORE_AMOSTRA).delete('atual');
      tx.oncomplete = function () {
        resolve(true);
      };
      tx.onerror = function () {
        reject(tx.error);
      };
    });

    return true;
  } catch (erro) {
    return false;
  }
}
