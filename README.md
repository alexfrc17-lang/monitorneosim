# NeoMonitor Pro 3.0

Aplicación web para simulación neonatal remota.

## Funciones

- Frecuencia cardíaca.
- SpO₂.
- ECG animado.
- Pletismografía animada.
- Sonido sincronizado con la frecuencia cardíaca.
- Cronómetro.
- Sesión mediante código de seis dígitos.
- QR para abrir el monitor.
- Reconexión automática.
- Compatible con Render.

## Publicación en Render

1. Descomprima este archivo.
2. Sustituya en GitHub **todos los archivos anteriores** por el contenido de esta carpeta.
3. Compruebe que `server.js`, `package.json`, `render.yaml` y la carpeta `public` estén en la raíz.
4. Confirme los cambios en GitHub.
5. Render realizará un nuevo despliegue automáticamente.
6. Espere hasta ver `Live`.

## Comprobación

Abra:

`https://SU-DIRECCION.onrender.com/health`

Debe mostrar `ok: true` y `version: 3.0.0`.

## Uso

1. Abra la dirección pública.
2. Pulse **Crear sesión**.
3. Escanee el QR con el segundo dispositivo.
4. Pulse **Activar sonido** en el monitor.
