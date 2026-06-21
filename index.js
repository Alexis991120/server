/**
 * ╔══════════════════════════════════════════════════════════╗
 * ║  SEGMENTA — Proxy de Resolución de Túneles               ║
 * ║  JimenezSolutions — Infraestructura interna              ║
 * ║                                                          ║
 * ║  Este servidor es la ÚNICA pieza que conoce la clave     ║
 * ║  maestra de JSONBin. Las instalaciones de Segmenta en    ║
 * ║  las PCs de los clientes NUNCA ven esta clave — solo     ║
 * ║  hablan con este proxy mediante códigos de tienda cortos.║
 * ╚══════════════════════════════════════════════════════════╝
 *
 * Variables de entorno requeridas (configurar en el panel de
 * tu proveedor de hosting, NUNCA escribir la clave aquí):
 *   JSONBIN_MASTER_KEY = tu X-Master-Key de jsonbin.io
 *   PORT               = puerto (Render/Railway lo asignan solos)
 */

const express = require('express');
const axios   = require('axios');

const app = express();
app.use(express.json());

const JSONBIN_KEY  = process.env.JSONBIN_MASTER_KEY;
const JSONBIN_BASE  = 'https://api.jsonbin.io/v3/b';
const PORT          = process.env.PORT || 4000;

if (!JSONBIN_KEY) {
  console.error('\n❌ FALTA LA VARIABLE DE ENTORNO JSONBIN_MASTER_KEY');
  console.error('Configúrala en el panel de tu proveedor (Render/Railway) antes de iniciar.\n');
  process.exit(1);
}

// CORS abierto — las instalaciones de Segmenta llaman desde cualquier IP
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET,POST');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// ─── GENERADOR DE CÓDIGOS DE TIENDA ───────────────────────────────────────────
// Formato: XXXX-XXXX (letras/números, fácil de leer y compartir por teléfono)
function generateStoreCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin caracteres ambiguos (0,O,I,1,L)
  const part  = () => Array.from({length:4}, () => chars[Math.floor(Math.random()*chars.length)]).join('');
  return `${part()}-${part()}`;
}

// ─── MAPEO CÓDIGO → BIN_ID ──────────────────────────────────────────────────────
// Guardamos un bin "índice" único que mapea cada código corto a su bin_id real.
// Esto nos permite resolver por el código corto sin que el cliente nunca
// necesite conocer el bin_id de JSONBin.
let INDEX_BIN_ID = process.env.INDEX_BIN_ID || null;

async function ensureIndexBin() {
  if (INDEX_BIN_ID) return INDEX_BIN_ID;
  const response = await axios.post(JSONBIN_BASE, { codes: {} }, {
    headers: {
      'Content-Type': 'application/json',
      'X-Master-Key': JSONBIN_KEY,
      'X-Bin-Name': 'segmenta-index',
      'X-Bin-Private': 'true'
    }
  });
  INDEX_BIN_ID = response.data.metadata.id;
  console.log(`📌 Bin índice creado: ${INDEX_BIN_ID}`);
  console.log(`   Guarda este ID como variable de entorno INDEX_BIN_ID para reutilizarlo en reinicios.`);
  return INDEX_BIN_ID;
}

async function getIndex() {
  const id = await ensureIndexBin();
  const response = await axios.get(`${JSONBIN_BASE}/${id}/latest`, {
    headers: { 'X-Master-Key': JSONBIN_KEY }
  });
  return response.data.record.codes || {};
}

async function saveIndex(codes) {
  const id = await ensureIndexBin();
  await axios.put(`${JSONBIN_BASE}/${id}`, { codes }, {
    headers: { 'Content-Type': 'application/json', 'X-Master-Key': JSONBIN_KEY }
  });
}

// ─── REGISTRAR NUEVO SERVIDOR ──────────────────────────────────────────────────
// Llamado UNA VEZ por cada instalación-servidor en su primer arranque.
// Crea un bin nuevo en JSONBin y devuelve el código corto al cliente.
app.post('/register', async (req, res) => {
  try {
    const code = generateStoreCode();
    const initialData = {
      code,
      url: null,
      updated_at: new Date().toISOString(),
      business_name: req.body.business_name || null
    };

    const response = await axios.post(JSONBIN_BASE, initialData, {
      headers: {
        'Content-Type': 'application/json',
        'X-Master-Key': JSONBIN_KEY,
        'X-Bin-Name': `segmenta-${code}`,
        'X-Bin-Private': 'true'
      }
    });

    const binId = response.data.metadata.id;

    // Guardar el mapeo code → binId en el índice
    const codes = await getIndex();
    codes[code] = binId;
    await saveIndex(codes);

    res.json({ success: true, code, bin_id: binId });
  } catch (e) {
    console.error('Error en /register:', e.response?.data || e.message);
    res.status(500).json({ success: false, error: 'No se pudo registrar el servidor' });
  }
});

// ─── ACTUALIZAR URL DEL TÚNEL ──────────────────────────────────────────────────
// Llamado por el servidor de Segmenta cada vez que localtunnel le da una URL
// nueva (al arrancar, o si el túnel se cae y se reconecta).
app.post('/update-url', async (req, res) => {
  try {
    const { code, bin_id, url } = req.body;
    if (!code || !bin_id || !url) {
      return res.status(400).json({ success: false, error: 'Faltan code, bin_id o url' });
    }

    await axios.put(`${JSONBIN_BASE}/${bin_id}`, {
      code, url, updated_at: new Date().toISOString()
    }, {
      headers: {
        'Content-Type': 'application/json',
        'X-Master-Key': JSONBIN_KEY
      }
    });

    res.json({ success: true });
  } catch (e) {
    console.error('Error en /update-url:', e.response?.data || e.message);
    res.status(500).json({ success: false, error: 'No se pudo actualizar la URL' });
  }
});

// ─── RESOLVER URL ACTUAL POR CÓDIGO CORTO ──────────────────────────────────────
// Llamado por las PCs cliente (otras tiendas) cada cierto tiempo para saber
// cuál es la URL actual del servidor, usando SOLO el código corto (ej. SK7X-2KQ9).
app.get('/resolve/:code', async (req, res) => {
  try {
    const code = req.params.code.toUpperCase();
    const codes = await getIndex();
    const binId = codes[code];

    if (!binId) {
      return res.status(404).json({ success: false, error: 'Código de tienda no encontrado. Verifica que esté bien escrito.' });
    }

    const response = await axios.get(`${JSONBIN_BASE}/${binId}/latest`, {
      headers: { 'X-Master-Key': JSONBIN_KEY }
    });

    const record = response.data.record;
    if (!record?.url) {
      return res.status(404).json({ success: false, error: 'El servidor de esa tienda aún no ha publicado su URL. Intenta en unos segundos.' });
    }

    res.json({ success: true, url: record.url, updated_at: record.updated_at, business_name: record.business_name });
  } catch (e) {
    console.error('Error en /resolve:', e.response?.data || e.message);
    res.status(404).json({ success: false, error: 'No se pudo resolver el código de tienda' });
  }
});

app.get('/', (req, res) => res.json({ status: 'ok', service: 'Segmenta Tunnel Proxy — JimenezSolutions' }));

app.listen(PORT, () => {
  console.log(`✅ Segmenta Tunnel Proxy corriendo en puerto ${PORT}`);
});
