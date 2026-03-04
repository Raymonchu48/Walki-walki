# VoxLink Walkie-Talkie

Una aplicación de comunicación por voz en tiempo real (Push-To-Talk) inspirada en dispositivos de radio tácticos.

## Características
- 🎙️ **Push-To-Talk:** Comunicación instantánea manteniendo presionado el botón.
- 🔊 **Audio en tiempo real:** Transmisión de baja latencia mediante WebSockets.
- 📱 **PWA Ready:** Se puede instalar en el móvil (Añadir a pantalla de inicio).
- 🎨 **Diseño Táctico:** Interfaz inspirada en hardware real con animaciones fluidas.

## Requisitos
- [Node.js](https://nodejs.org/) (v18 o superior)
- npm (incluido con Node.js)

## Instalación Local

1. Instala las dependencias:
   ```bash
   npm install
   ```

2. Inicia el servidor de desarrollo:
   ```bash
   npm run dev
   ```

3. Abre tu navegador en `http://localhost:3000`.

## Despliegue (Producción)

Para subirlo a un servidor como Render, Railway o tu propio VPS:

1. Construye la aplicación:
   ```bash
   npm run build
   ```

2. Inicia el servidor de producción:
   ```bash
   npm start
   ```

**Nota:** El micrófono requiere una conexión segura (HTTPS) para funcionar en la mayoría de los navegadores modernos y dispositivos móviles.

## Tecnologías utilizadas
- **Frontend:** React, Tailwind CSS, Lucide Icons, Framer Motion.
- **Backend:** Node.js, Express, WebSockets (ws).
- **Herramientas:** Vite, TypeScript.
