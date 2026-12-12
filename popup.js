const DB_NAME = 'FolderPickerDB';
const STORE_NAME = 'handles';
const KEY_NAME = 'targetDir';
const IMAGE_EXTS = /\.(png|jpe?g|webp|gif|bmp)$/i;

const selectFolderBtn = document.getElementById('selectFolderBtn');
const folderNameEl = document.getElementById('folderName');
const searchInput = document.getElementById('searchInput');
const statusEl = document.getElementById('status');
const fileListEl = document.getElementById('fileList');

let allFiles = [];

// --- Работа с IndexedDB для запоминания папки ---
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveDirHandle(handle) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(handle, KEY_NAME);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getSavedDirHandle() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(KEY_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// --- Проверка прав и чтение папки ---
async function verifyPermission(dirHandle, askIfNeeded = false) {
  const opts = { mode: 'read' };
  if ((await dirHandle.queryPermission(opts)) === 'granted') return true;
  if (askIfNeeded && (await dirHandle.requestPermission(opts)) === 'granted') return true;
  return false;
}

async function loadFilesFromHandle(dirHandle, askPermission = false) {
  const allowed = await verifyPermission(dirHandle, askPermission);
  if (!allowed) {
    folderNameEl.textContent = dirHandle.name;
    setStatus('Нужно подтвердить доступ к папке — нажмите «Выбрать папку» или кликните сюда.', 'error');
    statusEl.style.cursor = 'pointer';
    statusEl.onclick = () => loadFilesFromHandle(dirHandle, true);
    return;
  }

  statusEl.style.cursor = 'default';
  statusEl.onclick = null;
  folderNameEl.textContent = dirHandle.name;
  folderNameEl.title = `Папка: ${dirHandle.name}`;

  const files = [];
  for await (const entry of dirHandle.values()) {
    if (entry.kind === 'file' && IMAGE_EXTS.test(entry.name)) {
      files.push(entry);
    }
  }

  // Сортировка по имени (можно поменять на сортировку по дате при желании)
  files.sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }));
  allFiles = files;

  searchInput.hidden = files.length === 0;
  searchInput.value = '';
  renderList(allFiles);

  if (files.length === 0) {
    setStatus('В выбранной папке нет изображений (.png, .jpg, .webp).');
  } else {
    setStatus(`Найдено картинок: ${files.length}. Нажмите на нужную:`);
  }
}

function renderList(files) {
  fileListEl.innerHTML = '';
  for (const fileHandle of files) {
    const li = document.createElement('li');
    li.className = 'file-item';

    const img = document.createElement('img');
    img.className = 'thumb';
    // Подгружаем миниатюру
    fileHandle.getFile().then(file => {
      img.src = URL.createObjectURL(file);
    });

    const span = document.createElement('span');
    span.className = 'file-name';
    span.textContent = fileHandle.name;
    span.title = fileHandle.name;

    li.append(img, span);
    li.addEventListener('click', () => copyImageToClipboard(fileHandle, li));
    fileListEl.appendChild(li);
  }
}

// --- Конвертация в PNG и запись в буфер обмена ---
function convertToPngBlob(file) {
  return new Promise((resolve, reject) => {
    if (file.type === 'image/png') {
      resolve(file);
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Не удалось сконвертировать в PNG'));
      }, 'image/png');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Ошибка чтения изображения'));
    };
    img.src = url;
  });
}

async function copyImageToClipboard(fileHandle, liElement) {
  try {
    const file = await fileHandle.getFile();
    const pngBlob = await convertToPngBlob(file);
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': pngBlob })
    ]);

    document.querySelectorAll('.file-item.copied').forEach(el => el.classList.remove('copied'));
    liElement.classList.add('copied');
    setStatus(`Скопировано: ${fileHandle.name} (можно жать Ctrl+V)`, 'success');
  } catch (err) {
    console.error(err);
    setStatus(`Ошибка копирования: ${err.message}`, 'error');
  }
}

function setStatus(text, type = '') {
  statusEl.textContent = text;
  statusEl.className = `status ${type}`.trim();
}

// --- События ---
selectFolderBtn.addEventListener('click', async () => {
  try {
    const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
    await saveDirHandle(dirHandle);
    await loadFilesFromHandle(dirHandle, false);
  } catch (err) {
    if (err.name !== 'AbortError') {
      setStatus(`Ошибка выбора папки: ${err.message}`, 'error');
    }
  }
});

searchInput.addEventListener('input', () => {
  const q = searchInput.value.trim().toLowerCase();
  const filtered = allFiles.filter(f => f.name.toLowerCase().includes(q));
  renderList(filtered);
});

// Автозагрузка сохранённой папки при открытии попапа
(async function init() {
  const savedHandle = await getSavedDirHandle();
  if (savedHandle) {
    await loadFilesFromHandle(savedHandle, false);
  }
})();