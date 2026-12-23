# Despacho

Centro de entregas en vivo sobre las calles reales de la Ciudad de Guatemala. Cierra una calle y mira cómo se recalculan las rutas, cambian de manos los pedidos y se mueven las horas de llegada.

**[Abrir la demostración](https://despacho-live-operations.vercel.app)** · [Read in English](README.md)

![Boulevard Vista Hermosa cerrado: tres rutas recalculadas y un pedido reasignado](docs/close-a-street.png)

> Es un proyecto de demostración. Repartidores, clientes, negocios, teléfonos y pedidos son inventados. Las calles son reales y vienen de OpenStreetMap.

## Qué hace

- Cuarenta repartidores recorren calles reales y respetan el sentido de las vías y los giros prohibidos.
- Los pedidos entran solos y se asignan por desvío, carga y hora prometida. Cada asignación muestra las cifras que comparó.
- Puedes cerrar una calle, hacer que llueva, empezar la hora pico o dejar a un repartidor sin conexión. Todo se recalcula, nada está grabado.
- Un pedido se reasigna arrastrándolo, o con el botón y el teclado. Se puede deshacer.
- La línea de tiempo vuelve a cualquier momento del día y lo repite a 1x, 10x o 60x.
- El enlace o código QR de seguimiento se mueve sincronizado con el panel y muestra solo ese pedido.
- Al tocar una barra de una gráfica se filtran el mapa y las listas. El día se exporta a Excel o PDF.
- Está en español e inglés, con un diseño propio para celular.

![Celular: calle cerrada, detalle del pedido y seguimiento del cliente](docs/phone.png)

## Cómo funciona

**Un motor en dos lugares.** `src/core` es una simulación determinista por eventos. Su estado depende solo del grafo de calles, una semilla y una lista de eventos. El panel la ejecuta en un Web Worker y el servidor usa el mismo código. La base de datos guarda lo que hizo el visitante, nunca posiciones.

**Rutas.** A* sobre tramos con dirección, así que los giros prohibidos y las vueltas en U son parte de la búsqueda. Las distancias exactas a seis puntos de referencia dan cotas inferiores ajustadas. La lluvia, la hora pico y los cierres solo hacen más lentas las calles, por lo que esas cotas siguen siendo válidas. Las pruebas comparan cada resultado con una búsqueda exhaustiva.

**Asignación.** Se preseleccionan los repartidores cercanos con espacio. Para cada uno, el motor busca el mejor lugar para recoger y entregar dentro de su plan, y puntúa el tiempo agregado, la carga y los retrasos que causaría a otros clientes.

**Qué calle cerrar.** El botón ensaya hasta 18 cierres reales sobre la ciudad actual, cuenta sus consecuencias y elige el que más importa.

**Seguimiento privado.** El enlace nunca recibe la semilla ni los demás pedidos. El servidor adelanta la ciudad y devuelve solo el recorrido y las horas de ese pedido. Esa respuesta es válida hasta que alguien cambie la ciudad, así que el celular solo pregunta si cambió el número del último evento.

**Volver atrás.** El worker guarda una copia cada cinco minutos simulados y repite desde la más cercana. El mismo mecanismo absorbe un evento que llega tarde.

**Dibujo.** MapLibre dibuja la ciudad y solo trabaja cuando se mueve la cámara. Los repartidores y las rutas tienen su propio lienzo. Si los cuadros se atrasan, el detalle baja solo. Una imagen fija del mapa y los repartidores en movimiento aparecen antes de que cargue MapLibre; en celular carga con el primer toque.

## Seguridad

- Todo lo que llega al servidor se valida con Zod, y solo se aceptan cambios desde el mismo origen.
- Cada visitante tiene una ciudad privada detrás de una cookie `HttpOnly`, `Secure` y `SameSite`. Las sesiones y los enlaces son valores aleatorios de 192 bits y solo se guarda su hash.
- Content Security Policy estricta, con un nonce por solicitud.
- Límites por visitante y por ciudad. Las ciudades dejan de ser accesibles a las 24 horas y una tarea diaria las borra.
- El texto que Excel podría ejecutar como fórmula se neutraliza al exportar.

## Ejecutarlo

```bash
npm install
npm run dev
```

Sin `DATABASE_URL`, el servidor de desarrollo usa un Postgres temporal dentro del proceso, así que no hay nada que configurar. En producción, define `DATABASE_URL` y ejecuta `npm run db:deploy`.

```bash
npm test            # rutas, asignación, simulación, API y exportación
npm run build
npm run test:e2e    # pruebas de navegador en computadora y celular
```

Para regenerar el mapa, mira la sección correspondiente en [README.md](README.md#rebuild-the-map).

## Licencias

Código: [MIT](LICENSE). Datos del mapa: © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright), [ODbL](https://opendatacommons.org/licenses/odbl/); los archivos de `public/map` son una base de datos derivada con la misma licencia. Tipografía: Overpass, [SIL OFL](public/fonts/OFL.txt).

Hecho por Juan Pablo Meza.
