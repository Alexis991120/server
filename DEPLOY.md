# Segmenta Tunnel Proxy — Despliegue

Este proxy es **solo para ti (JimenezSolutions)**. Nunca se distribuye a clientes.
Es la única pieza que conoce tu clave maestra de JSONBin.

## Por qué existe

Las instalaciones de Segmenta MultiNegocio en las PCs de tus clientes hablan con
este proxy usando solo un **código corto de tienda** (ej. `SK7X-2KQ9`). El proxy
es el único que tiene tu clave de JSONBin y hace las llamadas reales. Así la
clave nunca viaja dentro del software que entregas a clientes.

## Desplegar en Render.com (gratis)

1. Crea una cuenta en [render.com](https://render.com) (puedes usar tu GitHub)
2. Click en **New +** → **Web Service**
3. Sube esta carpeta (`segmenta-proxy/`) a un repositorio de GitHub tuyo
   (puede ser privado), y conéctalo en Render
4. Configuración del servicio:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Plan:** Free
5. En la sección **Environment Variables**, agrega:
   - `JSONBIN_MASTER_KEY` = tu clave X-Master-Key de jsonbin.io
   - (déjalo así, `INDEX_BIN_ID` se genera solo la primera vez — revisa los logs
     del primer arranque y cópialo aquí para que no se cree un bin índice nuevo
     cada vez que Render reinicie el servicio en el plan gratuito)
6. Click en **Create Web Service**
7. Render te da una URL pública, ej: `https://segmenta-proxy.onrender.com`

## Después del primer despliegue

Revisa los logs en Render, busca una línea como:
```
📌 Bin índice creado: 65abc123...
```
Copia ese ID y agrégalo como variable de entorno `INDEX_BIN_ID` en Render,
luego reinicia el servicio. Esto evita que se cree un bin índice nuevo cada
vez que el plan gratuito "duerme" y se reinicia.

## Conectar Segmenta a tu proxy

Una vez tengas tu URL del proxy (ej. `https://segmenta-proxy.onrender.com`),
dime cuál es y la embebo directamente en el código de Segmenta MultiNegocio
(en `server/tunnel-client.js`), igual que la clave pública RSA — esta URL **sí**
es segura de distribuir porque no da acceso a nada sensible, solo permite
registrar/consultar códigos de tienda.

## Nota sobre el plan gratuito de Render

El plan free "duerme" el servicio tras 15 minutos sin uso, y tarda unos 30-50
segundos en despertar con la primera petición. Para Segmenta esto está bien
porque las consultas de resolución de URL no son urgentes (se reintenta cada
cierto tiempo), pero si quieres velocidad instantánea siempre, considera el
plan pagado de Render (~$7 USD/mes) más adelante.
