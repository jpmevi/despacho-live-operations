export type Lang = "es" | "en";

const es = {
  title: "Despacho: centro de entregas en vivo",
  description: "Demostración de un centro de despacho: 40 repartidores sobre calles reales de la Ciudad de Guatemala, rutas que se recalculan al cerrar una calle y seguimiento sincronizado para el cliente.",
  heading: "Entregas en vivo, Ciudad de Guatemala",
  simulated: "Ciudad simulada. Personas, negocios y pedidos inventados.",
  simulatedShort: "Datos simulados",
  otherLang: "English", otherLangShort: "EN",
  close: "Cerrar una calle", closing: "Elige una calle en el mapa", pickStreet: "Elegir en el mapa", cancel: "Cancelar",
  reopen: "Reabrir", rain: "Lluvia", rush: "Hora pico", dropCourier: "Repartidor sin conexión", bringBack: "Reconectar",
  situations: "Provocar una situación",
  onTime: "a tiempo", of: "de", deliveries: "entregas", delivered: "entregadas", late: "Con retraso", lateDone: "Entregadas tarde", average: "Tiempo promedio", sales: "Ventas", active: "En curso",
  tabs: { orders: "Pedidos", couriers: "Repartidores", day: "El día" },
  filters: { active: "En curso", late: "Con retraso", delivered: "Entregados" },
  allClear: "Ningún pedido con retraso.", noOrders: "Todavía no hay pedidos. Entran solos en unos segundos.", noneInZone: "Sin pedidos aquí con este filtro.", clearFilter: "Quitar filtro",
  loadingCity: "Preparando la ciudad", loadingMap: "Cargando el mapa",
  status: { waiting: "Sin repartidor", toShop: "Va por el pedido", atShop: "En el local", queued: "Asignado", onboard: "En camino", atDoor: "Entregando", delivered: "Entregado", noRoute: "Sin ruta posible", offline: "Sin conexión" },
  phase: { idle: "Libre", toShop: "Va al local", toDoor: "Va a entregar", atShop: "En el local", atDoor: "Entregando", blocked: "Sin ruta posible", offline: "Sin conexión", patrol: "Libre, buscando zona" },
  min: "min", promised: "Prometido", arrives: "Llega", arrived: "Llegó", from: "De", to: "A", items: (n: number) => (n === 1 ? "1 producto" : `${n} productos`),
  load: (n: number) => (n === 0 ? "sin carga" : n === 1 ? "1 pedido" : `${n} pedidos`),
  back: "Volver", follow: "Seguir", following: "Siguiendo", courier: "Repartidor", order: "Pedido", stops: "Próximas paradas", pickup: "Recoger", drop: "Entregar", noStops: "Sin paradas. Tomará el próximo pedido cercano.",
  offlineNote: "Última posición conocida. Sus pedidos por recoger pasaron a otros repartidores.",
  noRouteNote: "Ninguna calle abierta llega a esta dirección. Se retoma al reabrir la calle.",
  why: (c: string) => `Por qué ${c}`,
  reason: {
    ontime: "Es quien llega antes de la hora prometida.", nearest: "Es quien llega antes al local.", lighter: "Llega casi igual de rápido con menos carga.",
    route: "El pedido queda de paso en la ruta que ya lleva.", manual: "Asignado a mano.", only: "Era el único disponible con espacio.",
  },
  compare: { courier: "Repartidor", pickup: "Al local", load: "Carga", eta: "Entrega" },
  reassign: "Reasignar", reassignTo: (o: string) => `Dar ${o} a otro repartidor`, reassignHint: "También puedes arrastrarlo a un repartidor del mapa o de la lista.", noOption: "Ningún otro repartidor puede tomarlo ahora.",
  dropHere: "Suéltalo sobre un repartidor", wouldArrive: "llegaría", tooLate: "Ya va en camino con el cliente",
  moved: (o: string, c: string) => `${o} pasó a ${c}`, undo: "Deshacer", undone: "Cambio deshecho",
  share: "Compartir seguimiento", shareTitle: "Seguimiento para el cliente", shareText: "Ábrelo en el celular: se mueve sincronizado con este panel.", copy: "Copiar enlace", copied: "Enlace copiado", open: "Abrir", closeDialog: "Cerrar",
  shareLimit: "Llegaste al máximo de enlaces para esta ciudad.", shareOffline: "El seguimiento necesita conexión con el servidor.",
  impact: {
    close: (s: string) => `${s} cerrada`, reopen: (s: string) => `${s} reabierta`, rainOn: "Empezó a llover", rainOff: "Dejó de llover", rushOn: "Empezó la hora pico", rushOff: "Terminó la hora pico",
    offline: (c: string) => `${c} perdió conexión`, online: (c: string) => `${c} volvió`,
    routes: (n: number) => (n === 1 ? "1 ruta recalculada" : `${n} rutas recalculadas`), and: "y",
    rerouted: (n: number) => (n === 1 ? "1 llegada cambió" : `${n} llegadas cambiaron`), moved: (n: number) => (n === 0 ? "ningún pedido reasignado" : n === 1 ? "1 pedido reasignado" : `${n} pedidos reasignados`), none: "Ninguna entrega se ve afectada.",
    was: "antes", more: (n: number) => `y ${n} más`, now: "Qué cambió", dismiss: "Ver el resumen",
  },
  unnamed: "Calle sin nombre",
  live: "En vivo", past: "Viendo el pasado", backToLive: "Volver a en vivo", speed: "Velocidad", timeline: "Hora del día", pastNote: "Vuelve a en vivo para hacer cambios.",
  day: { byHour: "Entregas por media hora", byZone: "Pedidos por zona", onTime: "A tiempo", late: "Tarde", excel: "Excel", pdf: "PDF", export: "Reporte del día", building: "Preparando", failed: "No se pudo crear el archivo. Intenta de nuevo." },
  dayOver: "El día terminó", dayOverText: "Ya no entran pedidos. Puedes revisar el día en la línea de tiempo o empezar otro.", newDay: "Empezar otro día",
  net: { offline: "Sin internet. La ciudad sigue en tu equipo y tus cambios se guardan al volver la conexión.", local: "Sin conexión con el servidor. Ves una ciudad local, sin enlace de seguimiento.", events: "Llegaste al límite de cambios de esta ciudad. Empieza otro día para seguir probando.", limit: "Demasiados cambios seguidos. Espera un minuto.", expired: "Esta ciudad cumplió 24 horas y se borró. Aquí tienes una nueva." },
  noWebgl: "Tu navegador no puede dibujar el mapa interactivo (WebGL). Ves una imagen fija con los repartidores en movimiento.",
  zoomIn: "Acercar", zoomOut: "Alejar", center: "Ver toda la ciudad", mapLabel: "Mapa de repartidores. La misma información está en las listas.", skip: "Ir a la lista de pedidos", sheet: "Panel", expand: "Ampliar panel", collapse: "Reducir panel",
  legend: { full: "Lleva pedido", empty: "Va al local", stop: "Detenido", off: "Sin conexión" },
  track: {
    title: "Sigue tu pedido", heading: (o: string) => `Tu pedido ${o}`, arrives: "Llega a las", arrivedAt: "Entregado a las", promised: "Prometido para las", late: (n: number) => `${n} min después de lo prometido`, onTime: "Va a tiempo", early: "Va a tiempo",
    waiting: "Buscando repartidor", assigned: "Preparando tu pedido", toShop: (c: string) => `${c} va por tu pedido`, onboard: (c: string) => `${c} va hacia ti`, delivered: "Pedido entregado", ahead: (n: number) => (n === 1 ? "Antes hace 1 parada" : `Antes hace ${n} paradas`), offline: "Tu repartidor perdió la señal. Ves su última posición.", noRoute: "Hay una calle cerrada y no hay paso por ahora.",
    received: "Recibido", picked: "Recogido", door: "Entregado", gone: "Este enlace ya no existe", goneText: "Los pedidos de demostración se borran a las 24 horas.", home: "Ver el centro de despacho", net: "Sin internet. La posición sigue estimándose.", paused: "Seguimiento en pausa", resume: "Continuar", shop: "Local", you: "Entrega",
  },
  error: "Algo falló al mostrar la ciudad.", retry: "Intentar de nuevo", notFound: "Esta página no existe",
};

export type Dict = typeof es;

const en: Dict = {
  title: "Despacho: live delivery dispatch",
  description: "A dispatch centre demo: 40 couriers on real Guatemala City streets, routes that recalculate when a street closes, and customer tracking that stays in sync.",
  heading: "Live deliveries, Guatemala City",
  simulated: "Simulated city. People, shops and orders are invented.",
  simulatedShort: "Simulated data",
  otherLang: "Español", otherLangShort: "ES",
  close: "Close a street", closing: "Pick a street on the map", pickStreet: "Pick on the map", cancel: "Cancel",
  reopen: "Reopen", rain: "Rain", rush: "Rush hour", dropCourier: "Courier offline", bringBack: "Reconnect",
  situations: "Cause a situation",
  onTime: "on time", of: "of", deliveries: "deliveries", delivered: "delivered", late: "Late", lateDone: "Delivered late", average: "Average time", sales: "Sales", active: "In progress",
  tabs: { orders: "Orders", couriers: "Couriers", day: "The day" },
  filters: { active: "In progress", late: "Late", delivered: "Delivered" },
  allClear: "No late orders.", noOrders: "No orders yet. They arrive on their own in a few seconds.", noneInZone: "No orders here with this filter.", clearFilter: "Clear filter",
  loadingCity: "Setting up the city", loadingMap: "Loading the map",
  status: { waiting: "No courier yet", toShop: "Heading to the shop", atShop: "At the shop", queued: "Assigned", onboard: "On the way", atDoor: "Handing over", delivered: "Delivered", noRoute: "No route available", offline: "Offline" },
  phase: { idle: "Free", toShop: "Heading to a shop", toDoor: "Delivering", atShop: "At the shop", atDoor: "Handing over", blocked: "No route available", offline: "Offline", patrol: "Free, moving to a busy area" },
  min: "min", promised: "Promised", arrives: "Arrives", arrived: "Arrived", from: "From", to: "To", items: (n) => (n === 1 ? "1 item" : `${n} items`),
  load: (n) => (n === 0 ? "no load" : n === 1 ? "1 order" : `${n} orders`),
  back: "Back", follow: "Follow", following: "Following", courier: "Courier", order: "Order", stops: "Next stops", pickup: "Pick up", drop: "Deliver", noStops: "No stops. Will take the next order nearby.",
  offlineNote: "Last known position. Orders not yet collected went to other couriers.",
  noRouteNote: "No open street reaches this address. It resumes when the street reopens.",
  why: (c) => `Why ${c}`,
  reason: {
    ontime: "The one who makes it before the promised time.", nearest: "The one who reaches the shop first.", lighter: "Nearly as fast, with a lighter load.",
    route: "The order is on the way of the current route.", manual: "Assigned by hand.", only: "The only one with room.",
  },
  compare: { courier: "Courier", pickup: "To shop", load: "Load", eta: "Delivery" },
  reassign: "Reassign", reassignTo: (o) => `Give ${o} to another courier`, reassignHint: "You can also drag it onto a courier on the map or in the list.", noOption: "No other courier can take it right now.",
  dropHere: "Drop it on a courier", wouldArrive: "would arrive", tooLate: "Already on its way to the customer",
  moved: (o, c) => `${o} went to ${c}`, undo: "Undo", undone: "Change undone",
  share: "Share tracking", shareTitle: "Customer tracking", shareText: "Open it on a phone: it moves in sync with this panel.", copy: "Copy link", copied: "Link copied", open: "Open", closeDialog: "Close",
  shareLimit: "You reached the maximum number of links for this city.", shareOffline: "Tracking needs a connection to the server.",
  impact: {
    close: (s) => `${s} closed`, reopen: (s) => `${s} reopened`, rainOn: "It started to rain", rainOff: "The rain stopped", rushOn: "Rush hour started", rushOff: "Rush hour ended",
    offline: (c) => `${c} went offline`, online: (c) => `${c} is back`,
    routes: (n) => (n === 1 ? "1 route recalculated" : `${n} routes recalculated`), and: "and",
    rerouted: (n) => (n === 1 ? "1 arrival changed" : `${n} arrivals changed`), moved: (n) => (n === 0 ? "no order reassigned" : n === 1 ? "1 order reassigned" : `${n} orders reassigned`), none: "No delivery is affected.",
    was: "was", more: (n) => `and ${n} more`, now: "What changed", dismiss: "Show the summary",
  },
  unnamed: "Unnamed street",
  live: "Live", past: "Viewing the past", backToLive: "Back to live", speed: "Speed", timeline: "Time of day", pastNote: "Go back to live to make changes.",
  day: { byHour: "Deliveries per half hour", byZone: "Orders by zone", onTime: "On time", late: "Late", excel: "Excel", pdf: "PDF", export: "Day report", building: "Preparing", failed: "The file could not be created. Try again." },
  dayOver: "The day is over", dayOverText: "No more orders come in. Review the day on the timeline or start another one.", newDay: "Start another day",
  net: { offline: "No internet. The city keeps running on your device and changes are saved when you are back.", local: "Cannot reach the server. This is a local city, without tracking links.", events: "You reached the limit of changes for this city. Start another day to keep trying.", limit: "Too many changes in a row. Wait a minute.", expired: "That city turned 24 hours old and was deleted. Here is a new one." },
  noWebgl: "Your browser cannot draw the interactive map (WebGL). This is a still image with couriers moving on top.",
  zoomIn: "Zoom in", zoomOut: "Zoom out", center: "Show the whole city", mapLabel: "Courier map. The lists hold the same information.", skip: "Skip to the order list", sheet: "Panel", expand: "Expand panel", collapse: "Collapse panel",
  legend: { full: "Carrying an order", empty: "Heading to a shop", stop: "Stopped", off: "Offline" },
  track: {
    title: "Track your order", heading: (o) => `Your order ${o}`, arrives: "Arrives at", arrivedAt: "Delivered at", promised: "Promised by", late: (n) => `${n} min past the promised time`, onTime: "On time", early: "On time",
    waiting: "Finding a courier", assigned: "Preparing your order", toShop: (c) => `${c} is collecting your order`, onboard: (c) => `${c} is on the way`, delivered: "Order delivered", ahead: (n) => (n === 1 ? "1 stop before yours" : `${n} stops before yours`), offline: "Your courier lost signal. This is the last known position.", noRoute: "A street is closed and there is no way through for now.",
    received: "Received", picked: "Collected", door: "Delivered", gone: "This link no longer exists", goneText: "Demo orders are deleted after 24 hours.", home: "See the dispatch centre", net: "No internet. The position keeps being estimated.", paused: "Tracking paused", resume: "Continue", shop: "Shop", you: "Delivery",
  },
  error: "Something failed while showing the city.", retry: "Try again", notFound: "This page does not exist",
};

export const dict: Record<Lang, Dict> = { es, en };

const pad = (n: number) => String(n).padStart(2, "0");
/** 24-hour clock from ms since midnight. */
export const hhmm = (t: number) => `${pad(Math.floor(t / 3_600_000) % 24)}:${pad(Math.floor(t / 60_000) % 60)}`;
export const hhmmss = (t: number) => `${hhmm(t)}:${pad(Math.floor(t / 1000) % 60)}`;
export const money = (cents: number, lang: Lang, digits = 0) =>
  new Intl.NumberFormat(lang === "es" ? "es-GT" : "en-US", { style: "currency", currency: "GTQ", currencyDisplay: "narrowSymbol", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(cents / 100);
