# WORLD3D Manager

Panel de producción de WORLD3D: cola de impresión, envíos, clientes, stats, productos y máquinas. Pensado para dejarlo fijo en el iPad al lado de las impresoras (modo kiosco) y también en el celular.

## Pedidos web (pestaña 🌐 Web)

Los pedidos que entran por world3d.com.bo viven en Supabase (la misma base del sitio). El Manager los lee desde ahí:

- **Esperando pago** → botón *Pago confirmado* (pregunta si ya viste el dinero en el banco) o *Recordar* por WhatsApp.
- **Pagados** → *Pasar a la cola*: crea un trabajo por cada ítem (con el pago ya cargado como adelanto, el color y el teléfono del cliente) y pone el pedido *en producción* en el sitio.
- **En producción** → cuando todos sus trabajos quedan *Listo*, el pedido pasa solo a *listo* en el sitio; cuando todos se entregan, a *entregado*. El seguimiento del cliente se mueve solo.
- Cada tarjeta tiene *Avisar*: abre WhatsApp con el mismo mensaje que usa el panel del sitio para ese estado.

Los pedidos se actualizan al entrar, cada minuto y cada vez que volvés a la app.

## Cuenta

Se entra solo con Google, con la cuenta admin de WORLD3D (la que está en la tabla `admins` de Supabase). Para que el login funcione desde el Manager hay que agregar su dirección en Supabase:

1. Supabase > Authentication > URL Configuration > **Redirect URLs**: agregar `https://TU-DOMINIO-DEL-MANAGER/**` (la URL de Vercel donde está publicado, y `http://localhost:3000/**` si lo probás en la compu).
2. Listo: el botón *Entrar con Google* usa el mismo Client ID que el sitio.

## Modo kiosco

Arriba se elige **Pedidos** (todos los trabajos por etapa en tarjetas grandes: En cola, Imprimiendo, Listos y Para entregar, cada uno con su botón; en vertical se ven una etapa debajo de la otra) o **Calendario** (las entregas de la semana, un día por columna; con el iPad parado se ve como agenda, un día por fila). Tocando una entrega se ve el detalle y su acción principal (iniciar, terminado, entregado…). Las flechas cambian de semana y *Hoy* vuelve a la actual. La vista elegida queda guardada en el iPad.

## Agregar a inicio en el iPad

Abrir el Manager en Safari > Compartir > *Agregar a pantalla de inicio*. Queda con el ícono de WORLD3D y sin la barra del navegador.

## Aviso de pedido nuevo

Con el Manager abierto (por ejemplo en el iPad, en modo kiosco), cuando entra un pedido o un pago nuevo en la web suena una campanita, aparece un cartel arriba y el ícono muestra cuántos pedidos esperan algo de vos. Los pedidos llegan en vivo (Supabase Realtime sobre la tabla `pedidos`, activado con `alter publication supabase_realtime add table public.pedidos;`) y además se revisan cada 60 segundos por las dudas. En iPad hay que tocar la pantalla una vez después de abrir la app para que el sonido quede habilitado (regla de iOS).

Con la pantalla apagada o la app cerrada, el aviso que llega es el de **Telegram** (el bot del sitio): instalá Telegram en el iPad con la misma cuenta.

## Contador de impresión

Cada trabajo guarda cuándo arrancó el tramo actual (`runStart`) y cuánto faltaba en ese momento (`remaining`). Cada pantalla calcula lo que falta con el reloj, sin escribir en la base, así tener varias pantallas abiertas ya no acelera el contador. Al pausar se congela lo que falta.

## Datos al día (kiosco)

La cola escucha a Firestore en vivo. Si la conexión se corta y no vuelve sola (por ejemplo el iPad días en kiosco y iOS suspendiendo la app), el Manager lo detecta: reconecta a los 1,5 min, recarga la página a los 6 min (si no estás cargando un pedido), recarga al volver a la app después de 30 min dormida, y el kiosco se recarga solo una vez de madrugada (4:00). Mientras no está al día muestra *Reconectando… · Actualizar ahora*; el kiosco muestra *En vivo* cuando todo está bien.

El cierre automático de impresiones terminadas solo corre con datos al día y con una transacción que vuelve a leer del servidor: una pantalla con datos viejos ya no puede pisar un trabajo entregado.

## Rapidez

- Solo se arma la pantalla que estás viendo (antes se armaban las 7 en cada actualización del reloj de 20 s).
- La librería de Excel se baja recién al tocar *Exportar* (~280 KB menos al abrir).
- `public/sw.js` guarda la app y las fuentes en el dispositivo: abre al instante. La página siempre se pide primero a internet (versión nueva); los datos (Firebase, Supabase) nunca pasan por el caché.
- Esqueleto con forma de tarjetas en `public/index.html` mientras arranca, y en la app mientras llega la cola.
- Listas largas con `content-visibility: auto`: lo que está fuera de pantalla no se dibuja.

## Estilo

Estilos globales en `src/estilos.css`. Escala única: letra 12·13·14·16·18·20·22·24·28·32, bordes `C.rXs/rSm/rMd/r/rPill`, espacios de a 2 px. Fuentes Rubik y Outfit desde `index.html`. Transiciones cortas (pestañas, ventanas, destello al cambiar de etapa) que se apagan con *Reducir movimiento*.

## Sin conexión

La cola se guarda en el dispositivo (caché de Firestore en IndexedDB). Si se corta el internet se sigue viendo todo y lo que tocás se guarda al instante; se sube solo cuando vuelve la señal. Arriba aparece un aviso mientras no hay conexión. La pestaña Web sí necesita internet.

## Plata

- **Cobrado**: adelantos (el día que se tomó el pedido) + saldos (el día que se cobraron: al entregar, o después si quedó debiendo).
- **Vendido**: suma de los pedidos por fecha en que se tomaron, cobrados o no.
- **Por cobrar**: precio − adelanto de lo que todavía no se entregó, más lo que se entregó y quedó debiendo.

Al marcar *Entregado* un trabajo con saldo, el Manager pregunta si se cobró en **efectivo**, por **QR / transferencia**, o si **queda debiendo** (`debe: true`). Lo que se debe aparece en Inicio (*Para hacer seguimiento*), en Envíos (*Te deben*) y en la ficha del cliente, con el botón *Cobrar*.

## Ganancia, mantenimiento y fallas

- **Ganancia real**: cada trabajo calcula su costo (filamento según el costo por kg del material + horas de máquina × (luz + desgaste)) y muestra *Ganás Bs X · %*. Si el margen queda debajo del mínimo, avisa *Precio bajo* con el precio sugerido. En Stats › Utilidad se ve la utilidad neta del período (filamento, máquina y fallas aparte), la lista de trabajos con margen bajo y se editan luz/hora, desgaste/hora y margen mínimo (`config/operacion`).
- **Mantenimiento**: en Máquinas, cada impresora muestra las horas impresas y sus tareas (cada X horas). *Hecho* reinicia la cuenta; tocando "cada X h" se cambia el intervalo. Lo vencido aparece en Inicio y en el kiosco. Se guarda en el campo `mant` de cada impresora; la primera vez arranca desde las horas que ya tenía.
- **Fallas**: botón *Falló* en lo que se imprime, está pausado o recién terminado (también en el kiosco). Se anota el motivo y el filamento perdido (colección `fallas`) y el trabajo vuelve a la cola. Las horas impresas antes de fallar cuentan para el mantenimiento.
- **Nota de entrega**: botón *Nota* en lo listo o entregado. Arma una imagen con el logo (productos, total, adelanto, pagado o saldo). En iPad/celu se comparte directo a WhatsApp; en la compu se descarga y abre el chat del cliente.
- **Para recontactar** (Clientes): quienes compraron y no piden hace más de 2 meses, ordenados por lo que gastaron, con *Escribir* (WhatsApp con mensaje armado) o *Ahora no*. No vuelven a aparecer por 30 días (`config/recontactos`).

## Uso diario

- **Buscador**: la lupa del encabezado (o la tecla `/`) busca clientes, teléfonos, productos, notas y pedidos web.
- **Ficha del cliente**: tocá el nombre del cliente en cualquier tarjeta. Muestra lo que gastó, lo que debe, desde cuándo es cliente y lo que más pide, con *Nuevo pedido* y *WhatsApp*.
- **Sin recoger**: lo que está listo hace más de 3 días aparece en Inicio con *Recordar* (WhatsApp con el mensaje armado; queda anotado cuándo se le recordó).
- **Deslizar** (celu/iPad): una tarjeta a la derecha hace la acción principal (iniciar, listo, entregar…); a la izquierda pausa la impresión. Todo con *Deshacer*.

## Respaldo y resumen semanal

Todos los lunes a las 8:00 (hora de Bolivia), un Apps Script en la cuenta dueña del proyecto de Firebase (proyecto *WORLD3D Respaldo semanal* en script.google.com) hace dos cosas:

- **Respaldo**: copia trabajos, productos, impresoras y stock a una hoja de cálculo nueva en Drive, carpeta *WORLD3D · Respaldos del Manager*. Quedan las últimas 8 semanas; las más viejas van a la papelera.
- **Resumen por Telegram**: cobrado, vendido, entregados, por cobrar, cola, listos, atrasados y lo más pedido de la semana pasada, con el enlace al respaldo. Lo manda la función `resumen-semanal` de Supabase con el mismo bot del sitio. Si Telegram falla, llega por correo.

Además, cada 5 minutos revisa si terminó una impresión y manda un Telegram (*Terminó: … · Sigue en esa impresora: …*). Si no hay ninguna pantalla abierta, cierra el trabajo como lo haría el Manager. Solo avisa de lo que terminó solo por el contador (`finAuto`), no de lo que marcás a mano.

El código está en `respaldo/` (`Codigo.gs` y `appsscript.json`). Para reinstalarlo: pegar ambos archivos en un proyecto de Apps Script, agregar la propiedad de script `RESUMEN_SECRETO` (la misma clave que el secreto homónimo de Supabase) y ejecutar `instalar()` una vez. Para probar sin esperar al lunes, ejecutar `semanal()`.

## Alexa: "Mi taller"

Consultar el Manager por voz desde el parlante: *"Alexa, abre mi taller"* (resumen del día) o *"Alexa, pregúntale a mi taller…"*:

| Preguntás | Te dice |
|---|---|
| qué tengo para hoy · cómo va el taller | entregas de hoy, qué imprime cada máquina, cola, listos, atrasados y pedidos web |
| qué se está imprimiendo · cuánto le falta a la ka uno | trabajo, minutos que faltan y a qué hora termina (o si está libre y qué sigue) |
| qué hay en cola · qué sigue | cantidad, horas de impresión y los próximos trabajos |
| qué entregas tengo (hoy, mañana, el viernes…) | entregas de ese día y lo listo sin recoger |
| qué está atrasado | trabajos con entrega vencida |
| cuánto me deben | por cobrar y quién quedó debiendo |
| cuánto cobré (hoy, esta semana, este mes) | adelantos + saldos, con las mismas cuentas que el resumen semanal |
| hay pedidos en la web | pagados para pasar a la cola, esperando pago y cotizaciones |
| anota diez llaveros negros para Linda por ciento cincuenta bolivianos | arma el pedido y pregunta lo que falte (producto, cliente, precio, adelanto); lo lee y **solo lo guarda si decís que sí** |

| marca como listo lo de la ka uno · terminó la ender · ya está listo lo de Linda | pasa a *Listo* (como el botón del Manager) |
| marca como listo para envío el llavero · marca para envío lo de Linda | pasa a *Envío* (botón *Listo para envío*); si todavía figuraba imprimiéndose, lo avisa y lo pasa igual |
| van cuarenta del bore · llevo setenta de lo de Mario | pedidos de varias unidades: anota cuántas van hechas (todas = listo; menos = sigue en cola con lo que falta). *Marca como listo* en un pedido por tandas suma solo esa impresión |
| inicia lo siguiente en la ka uno · reanuda la hi | reanuda lo pausado o arranca el próximo de la cola de esa impresora (si está ocupada, avisa) |
| pausa la ender · pausa lo de Linda | pausa y congela lo que falta |
| Linda ya recogió · entregué lo de Linda · marca como entregado | entrega todo lo listo de ese cliente; si hay saldo pregunta efectivo, QR o queda debiendo (igual que el Manager) |

| qué impresoras están libres · estado de las impresoras | libres y qué tienen en cola; con el puente conectado, % y tiempo real de cada máquina, si se pausó o dio error, y lo que imprime fuera del Manager |
| falló la ka uno (se despegó) · falló el freno de mano | como el botón *Falló*: motivo (si no lo dijiste, lo pregunta), gramos y costo perdidos; el trabajo vuelve a la cola |
| cuánto cuestan veinte llaveros personalizados | precio de lista del catálogo × cantidad (los personalizados se siguen cotizando en la web) |
| qué mantenimiento toca · ya lavé la cama de la ka uno | tareas vencidas y próximas por horas impresas; anota una tarea como hecha (como el botón *Hecho*) |
| qué hay en stock · cuántos llaveros hay en stock | lo que hay en stock |
| el cierre del día | cobrado hoy, pedidos nuevos, entregas, terminados, entregas de mañana y cola |

**Avisos hablados (Voice Monkey)**: cuando el puente ve que una máquina terminó, se pausó o se canceló, el parlante lo dice solo ("Terminó Trofeo de pádel en la K1 Max"). Necesita una cuenta en voicemonkey.io con un *Speaker* vinculado al parlante y dos variables en Vercel: `VOICEMONKEY_TOKEN` y `VOICEMONKEY_DEVICE`. Entre las 22:00 y las 7:00 no avisa (se cambia con `VOICEMONKEY_SILENCIO`, por ejemplo `21-8`). Sin esas variables no hace nada. Código en `alexa/avisar.mjs`. Prueba: *"Alexa, pídele a mi taller que pruebe el aviso"*.

También avisa **pedidos web nuevos** ("Nuevo pedido por la web, número 125, de Carla Suárez: Organizador de cafetería, 95 bolivianos. Está esperando el pago.") y cotizaciones nuevas: un webhook de Supabase (Database › Webhooks › `aviso-alexa`, tabla `pedidos`, evento INSERT, POST a `https://world3dcuentas.vercel.app/api/aviso-web`) llama a `api/aviso-web.mjs`, que vuelve a leer el pedido en Supabase, solo avisa los de los últimos 30 minutos y una vez por pedido (`config/avisosWeb`). El pago no se avisa porque se confirma a mano.

**Mover la cola**: siempre lee lo que va a hacer y espera un *sí* (o la forma de pago). Si hay varios trabajos posibles los numera ("¿Cuál? 1: … 2: …") y se responde con el número o con el nombre ("la maceta", "lo de Pedro"; si no estaba entre los que leyó, lo busca en toda la cola). Para *listo* y *envío* también vale "todos". Sin nombre ("marca como listo", "marca como entregado") pregunta cuál.

**Órdenes cortas sin "pídele a mi taller"**: se hacen con rutinas de la app Alexa (Más › Rutinas › +). *Cuando digas*: "marca como listo" → acción *Personalizado*: "pídele a mi taller que marque como listo". Igual con "listo para envío" → "pídele a mi taller que marque como listo para envío" y "marca como entregado" → "pídele a mi taller que marque como entregado". La skill pregunta cuál y se contesta con el nombre o el número. Si la frase ya trae el producto, se usa la forma larga: "Alexa, pídele a mi taller que marque como listo el llavero de Carla". Antes de guardar revisa que el trabajo no haya cambiado desde el Manager mientras se hablaba; si cambió, no toca nada. Los pedidos web se siguen moviendo solos con el Manager abierto (iPad), como siempre.

**Anotar pedidos**: el trabajo entra a la cola como uno cargado a mano (estado *En cola*, primera impresora, nota "Anotado por voz con Alexa"). Con el catálogo completa material, color, tiempo y peso; si el precio es cero usa el precio de lista × cantidad. Si el cliente ya existe (nombre completo, o solo el nombre cuando hay uno solo así) copia su teléfono. La cantidad, si no se dice, es 1. El color se reconoce si va en la frase. Si Alexa repite el pedido no se duplica (id fijo por sesión y datos).

Las consultas solo leen. El código está en `api/alexa.mjs` (endpoint) y `alexa/` (firma de Amazon, lectura de Firestore/Supabase y frases). El modelo de voz está en `alexa/modelo/` (se genera con `node alexa/modelo/generar.mjs`; para cambiar frases o productos editá ese archivo, regenerá y pegá el JSON en la consola de Alexa › JSON Editor › Save › Build skill).

### Activarla (una sola vez)

1. **Firebase**: Configuración del proyecto › Cuentas de servicio › *Generar nueva clave privada*. Baja un `.json`.
2. **Vercel** (proyecto del Manager) › Settings › Environment Variables:
   - `FIREBASE_SERVICE_ACCOUNT`: todo el contenido del `.json`.
   - `SUPABASE_SECRET_KEY` (opcional, para los pedidos web): Supabase › Project Settings › API Keys › clave secreta (`sb_secret_…`) o la `service_role`.
3. **Consola de Alexa** (developer.amazon.com/alexa/console/ask, con la misma cuenta de Amazon del parlante): *Create Skill* › nombre "Mi taller", idioma **Spanish (US)** (o el que tenga el parlante), tipo *Other* › *Custom* › *Provision your own* › *Start from scratch*.
   - Build › Interaction Model › **JSON Editor**: pegar `alexa/modelo/es-US.json` (o `es-MX.json`) › *Save* › *Build skill*.
   - Build › **Endpoint** › HTTPS › Default Region: `https://DOMINIO-DEL-MANAGER/api/alexa` y en el certificado elegir *My development endpoint is a sub-domain of a domain that has a wildcard certificate from a certificate authority* (para `*.vercel.app`; con dominio propio, la primera opción).
   - Copiar el **Skill ID** (`amzn1.ask.skill.…`, arriba en Endpoint) y ponerlo en Vercel como `ALEXA_SKILL_ID`.
4. Vercel › Deployments › *Redeploy* para que tome las variables.
5. Consola de Alexa › **Test** › *Skill testing is enabled in: Development*. Ya funciona en todos los parlantes de esa cuenta, sin publicarla.

Seguridad: el endpoint solo responde a pedidos firmados por Amazon (certificado, firma SHA-256 y hora) y con el Skill ID de `ALEXA_SKILL_ID`. La clave de Firebase queda solo en Vercel.

## Pedidos de varias unidades (por tandas)
- Al iniciar (o al elegir qué pedido imprime una máquina) un pedido de más de una unidad, el Manager pregunta **cuántas piezas van en esa impresión**.
- Cuando la impresora termina, suma esas piezas: si todavía faltan, el pedido queda en cola («4/20 hechas») y **no** pasa a listo. Recién con la última placa queda listo para entregar.
- Al reanudar, vuelve a preguntar cuántas van en la próxima placa (propone las mismas que la anterior). «Marcar como listo» a mano lo da por terminado igual.
- El cliente ve en el seguimiento cuántas van listas y el avance del pedido entero.
- **Productos de varias partes** (ej. un porta audífonos de 2 piezas): en el pedido o en el producto poné **«Partes de cada unidad»**. El Manager cuenta piezas (unidades × partes): «1/2 piezas» y recién con la última pasa a listo. Si imprimís todas las partes juntas, elegí «Todas» al iniciar. Duración y peso se cargan del producto completo.

## Gráfica de ingresos
- En **Stats › Estadísticas** hay una gráfica de ingresos: **Día** (por hora), **Semana** y **Mes** (por día) y **Año** (por mes).
- **Vendido** suma el precio de los pedidos tomados; **Cobrado**, la plata que entró (adelantos el día del pedido y saldos el día que se cobraron).
- Con ‹ › vas a períodos anteriores y ves cuánto subió o bajó contra el anterior. Tocando una barra ves el detalle y podés abrir ese mes o ese día.

## Letra y legibilidad
- Una sola escala de letra en `src/estilos.css` (`--fs-aux` 14 px … `--fs-h` 25 px): nada que se lea a diario baja de 14 px. Para agrandar o achicar todo, se cambian esas variables.
- Textos secundarios más claros, barras de desplazamiento oscuras, tarjetas de producción en 2 columnas (4 solo en pantallas muy anchas).
- Probado sin desbordes en 360, 390, 768, 1024, 1366 y 1920 px.
- **Tamaño por aparato**: Compacta / Normal / Cómoda (en la compu abajo del menú lateral; en el celu en «Más»). Se guarda en ese aparato.
- En el celu el encabezado muestra solo el isotipo, avisos, buscar y «+»; el pedido con varios productos está en «Más».
- «Producción atrasada» (lo que todavía no se imprimió y ya pasó la fecha) es distinto de «Entregas vencidas» (cualquier pedido sin entregar con la fecha pasada, aunque ya esté listo).
- Los nombres de archivo del laminador se muestran legibles («Soporte L abrazadera hongos · PETG · 0,2 mm · 1 h 32 min»); el original queda en el detalle.

## Cómo se lee la cola (para no gastar la cuota)
- En vivo se escuchan solo tres cosas chicas: lo **activo** (en cola, imprimiendo, pausado, listo, para envío), lo **entregado en las últimas 3 semanas** y lo que quedó **debiendo**. Antes se escuchaba toda la colección y cada aparato que se conectaba de cero bajaba los 600+ pedidos.
- El **historial** (todo lo entregado) se baja una vez por día por aparato y se guarda en el aparato (`w3d-historial-v1`). Lo que el Manager escribe sobre un pedido viejo se aplica también a esa copia. En Máquinas se ve cuántos hay y se puede «Actualizar ahora».

## Control por voz (Claude)
- Botón del micrófono en el encabezado: decís, por ejemplo, «el pedido de Chloe ya está listo», «Linda ya recogió», «pausá la Hi» o «anotá 10 llaveros negros para Juan para el viernes». También se puede escribir.
- El navegador pasa la voz a texto y `/api/voz` se lo manda a Claude (claude-haiku-5-5) con un resumen de los pedidos activos, el catálogo y las máquinas. Claude devuelve qué haría; **nada se guarda hasta tocar «Confirmar»**, y un pedido nuevo abre el formulario ya completado para revisarlo.
- Si no está claro a qué pedido te referís, pregunta con opciones. Las preguntas («¿qué tengo para hoy?») se contestan en pantalla y en voz alta.
- «Llevame al pedido de Chloe» / «abrí la ficha de Juan» / «mostrame lo atrasado»: te lleva directo (sin confirmar, porque no cambia nada).
- Se puede charlar: mientras el panel está abierto recuerda lo hablado, así que se puede repreguntar. Para preguntas de planificación («si pongo ahora lo de Chloe, ¿me da para las 12 bobinas de Juan?») recibe el plan de cada máquina, los minutos que faltan de cada pedido, las entregas, el margen entre impresiones y el horario del taller.
- Modelo: claude-sonnet-5-5 (~1 centavo de dólar por orden).
- Necesita la variable **ANTHROPIC_API_KEY** en Vercel (console.anthropic.com → API Keys; cargada el 17-12-2026, clave «manager voz»). Solo la cuenta del taller puede usarlo.

## Consultas (grabar la charla con un cliente)
Pestaña **Consultas** (en el iPad, en la barra lateral; en el celu, en "Más"). Para cuando un cliente viene a preguntar y todavía no confirma:
1. **Nueva consulta**: nombre del cliente (y teléfono si lo tenés). La pantalla recuerda avisarle al cliente que vas a grabar.
2. **Empezar a grabar**. Dejá la app abierta y la pantalla prendida (la app pide que no se apague sola). Si vas a otra pestaña, sigue grabando y arriba aparece el reloj en rojo.
3. **Terminar y resumir**: Claude deja el resumen: piezas, colores, medidas, partes frágiles, qué pedirle al cliente (con botón para pedírselo por WhatsApp), sugerencias y lo que no hay que olvidar.
4. Cada consulta queda **pendiente**. Si el cliente confirma: **Confirmó: crear pedido** abre el formulario de siempre ya completado (una pieza → trabajo; varias → pedido de varios productos). Al guardarlo, la consulta pasa a **confirmada** y queda unida a su pedido. Si no confirma: **No confirmó** (queda en Descartadas y se puede volver atrás).

Se guarda en Firestore, colección `consultas` (las reglas de seguridad de siempre ya la cubren). **El audio no se guarda**: solo el texto y el resumen. También se pueden escribir las notas a mano en vez de grabar.

**Cómo pasa la voz a texto**
- **Sin configurar nada**: usa el dictado del iPad (gratis). Sirve, pero en una charla larga se corta seguido y entiende peor.
- **Mejor**: cargar en Vercel (Settings → Environment Variables) `GROQ_API_KEY` (Whisper de Groq, US$0,04 por hora de audio según su página) **o** `OPENAI_API_KEY` (gpt-4o-mini-transcribe). Con una de las dos, el iPad graba el audio en partes de 90 s y las pasa a texto mientras seguís hablando. Si están las dos, usa Groq. `TRANSCRIPCION_MODELO` cambia el modelo si hace falta.
- El resumen usa la misma `ANTHROPIC_API_KEY` del control por voz.
- Endpoints: `api/consulta-audio.mjs` (GET dice qué hay configurado; POST pasa una parte a texto) y `api/consulta-resumen.mjs`. Los dos exigen la sesión de la cuenta del taller.

## Modo privado (ojo del encabezado)
- Tapa en pantalla teléfonos, montos en Bs, notas y direcciones, en todas las secciones: Inicio, Cola, planificador, avisos, buscador, mapa y modo kiosco. No cambia nada guardado.
- Además de lo que tapa cada pantalla, hay una red de seguridad (`filtroPrivado`) que revisa todo lo que se dibuja y tapa teléfonos y Bs que se hayan escapado. Los nombres de clientes se ven completos (con iniciales no se sabía quién era quién). Al apagarlo, la pantalla se vuelve a dibujar con los datos reales.

## Capacidad y fin de impresión
- La capacidad de 24 h cuenta solo máquinas **conectadas**, separa **FDM y resina**, dice cuántas están en pausa y avisa **«Cálculo parcial»** cuando hay trabajos sin duración (con el % de trabajos con datos y el botón «Completar tiempos»). En el celu la lista de máquinas libres se despliega.
- Inicio: «Imprimiendo» cuenta solo lo que imprime; lo pausado se dice aparte.
- Cuando el puente cierra solo una impresión, aparece el aviso **«Terminó … ¿Salió bien?»** con Salió bien / Falló / Siguiente (arranca el próximo de esa máquina).
- Al anotar un trabajo que ya se hizo antes (mismo nombre), se completan duración (la real si la midió la impresora), peso, material, color, máquina y precio de la última vez, solo en los campos vacíos.

## Avisos (campana)
- Los avisos de las impresoras y los pedidos atrasados van a la **campana** del encabezado, con un contador (rojo si hay algo crítico). El panel los agrupa por máquina.
- A la vista, arriba de cada pantalla, solo quedan los **críticos** (pausa, cancelada, error), en una línea cada uno.
- Cada aviso se puede **posponer** 15 min, 1 h o hasta mañana a las 8, u **ocultar** hasta que cambie algo. El modo kiosco sigue mostrando los de las máquinas como antes.

## Inicio
- Orden: lo urgente (web por atender, atrasados, entregar hoy) → producción → impresoras → próximas entregas (4 días) → plata → seguimiento. En la compu, impresoras y cola van a la derecha.
- Tarjeta de impresora: nombre en una línea, estado y material, % grande con barra, lo que falta, y botones **Ver cámara** y **Vincular pedido**. El archivo largo se corta con «…».

## Formulario de trabajo
- En tres bloques plegables: **Datos del pedido**, **Producción** y **Pago**. Cerrados muestran un resumen (si falta el precio, lo avisa). En el celu arranca abierto solo el primero.
- El botón **Agregar a la cola** queda fijo abajo.

## Planificador
- Sección **Planificador** (en el celu, en «Más»; también desde Inicio › Impresoras): una fila por máquina con lo que imprime y su cola, y la hora estimada de fin. Se ve 12 h, 24 h o 3 días.
- Marca en rojo lo que terminaría después de la entrega acordada. Tocando un bloque: detalle, **Ver trabajo** o **Vincular pedido**.
- Suma un **margen entre impresiones** (por defecto 10 min, se cambia en el planificador) pero no las noches.
- Los trabajos sin duración no inventan tiempo: se marcan rayados y se puede cargar la duración ahí mismo.

## Zonas de clientes
- Cada pedido tiene un campo **Zona o ciudad** (con sugerencias: Equipetrol, Norte, Plan 3000, Urubó, Montero, Cochabamba…). Si el cliente ya compró antes, se completa solo.
- Los pedidos de la web toman la zona de la dirección de entrega o del texto de recepción («Envío a Montero», «calle Diego López» → Oeste).
- **Stats › Zonas** muestra un mapa de Santa Cruz (o de Bolivia) con un círculo por zona según clientes y plata, más la lista ordenada. Sirve para segmentar la pauta por zona y ver si conviene delivery propio o envíos a otros departamentos.

## Tarjeta de sellos
- Cada pedido **entregado** de Bs 30 o más suma un sello. Al pedido 8 le toca **Bs 20 de descuento**.
- En la tarjeta del pedido aparece la tarjeta de sellos; cuando es el pedido 8 sale el botón **🎁 Aplicar Bs 20** (baja el precio y queda marcado; se puede quitar).
- La ficha del cliente muestra cuántos sellos lleva, y la página de seguimiento de la web se los muestra al cliente.

## Seguridad

La cola en Firebase solo la puede leer y escribir la cuenta admin (`firestore.rules`). El Manager entra a Firebase con la misma cuenta de Google que a Supabase, usando el token que trae la sesión justo después de entrar. Si un dispositivo pierde la conexión con Firebase, aparece "Conectar con Google" una vez.

Requisitos en Firebase: Authentication > Sign-in method > **Google** activado, y las reglas de `firestore.rules` publicadas en Firestore Database > Reglas.

## Modo demo

`REACT_APP_DEMO=1 npm start` entra sin cuenta con datos de ejemplo: pedidos web y una cola de prueba en memoria (`src/datos.js`). No lee ni escribe tu cola real, así que se puede probar todo (borrar, iniciar, pasar a la cola) sin riesgo.

## Desarrollo

```
npm install
npm start
```

### Arranque rápido
- Entra con la sesión guardada en el dispositivo y no espera la consulta de admin si ya se confirmó antes en ese aparato (se vuelve a confirmar por detrás; si la cuenta deja de ser admin, sale).
- Al volver a la app después de un rato ya no recarga la página entera: se reconecta. Si en 6 min no quedó al día, recién ahí recarga.
- En la app instalada (iPad/celu) el caché de la cola toma el control al instante en vez de esperar a una ventana anterior cerrada de golpe.
- En "Más" (o abajo del menú lateral) dice cuánto tardó en abrir la última vez: "Abrió en X s · en vivo en Y s".

### Puente de impresoras (estado real de cada máquina)
- Un programita (`public/puente/puente.mjs`, Node 22+, sin dependencias) corre en la PC del taller (principal) y en un celular Android con Termux (respaldo). Busca solas las impresoras del wifi: Creality con Creality OS (K1 Max, Hi…) por el puerto 9999 y Elegoo Centauri Carbon 2 por MQTT. La de resina no tiene wifi.
- Manda lo que ve a `/api/puente`, que lo guarda en `maquinas/<id>` con la cuenta de servicio de Firebase (la misma de Alexa). La clave la crea el Manager en Máquinas → Conexión y queda en `config/puente`.
- El celular pregunta antes si la PC latió en los últimos ~3 minutos: si sí, queda en espera sin conectarse a las impresoras; si no, toma el control.
- Cuando una máquina termina de verdad se cierra el trabajo que imprimía en ella (`finImpresora`, y Telegram como siempre). Varias unidades con mucho por delante = terminó una tanda: queda en pausa con lo que falta.
- Mientras una máquina dice que sigue imprimiendo, ni el Manager ni el Apps Script cierran el trabajo por tiempo. El avance y lo que falta salen de la impresora ("según la impresora").
- Avisos arriba de cada pantalla y en el kiosco: imprime algo sin pedido (elegís cuál con un toque), pausa, cancelación, error, impresora nueva sin identificar. Telegram avisa pausas, cancelaciones, errores y si una se apaga en plena impresión.
- Instalar: Máquinas → Conexión con las impresoras → Instalar. El Manager arma una línea con la clave adentro: en la PC se pega en PowerShell (`$env:W3D_CLAVE=...; irm …/puente/instalar.ps1 | iex`); en el celu, con Termux + Termux:Boot de F-Droid, se pega en Termux (`curl -fsSL …/puente/instalar-celu.sh | W3D_CLAVE=... bash`).
- Pruebas sin red: `node impresoras/prueba.mjs`.
- **Cámara en vivo** (botón "Cámara" en Máquinas, Inicio y kiosco): el puente manda una imagen cada 2 s por un canal de tiempo real de Supabase con nombre secreto (sale de la clave). Se pausa sola a los 3 min. Funciona con todas: la Elegoo da video simple; la K1 Max (firmware nuevo) y las Hi usan WebRTC, que el puente lee con go2rtc (se baja solo, escucha solo en 127.0.0.1); con ffmpeg (también se baja solo) los convierte en JPEG para que se vean en cualquier navegador, y sin ffmpeg manda cuadros MP4.
- **Tiempos y gramos reales**: al cerrar un trabajo, la impresora informa minutos (`minReales`) y filamento (`gramosReales`, de los mm de 1,75); se suman por tanda. El costo y la ganancia usan eso. En Productos aparece "Real: … por unidad" con "Usar estos" para corregir el catálogo.
- **Uso de cada máquina** (Stats › Máquinas): % del día y del horario del taller imprimiendo, horas paradas, impresiones y cancelaciones (colección `impresiones`, una por impresión que termina o se cancela).
- **Máquina parada con cola** (Apps Script): en horario del taller, si una máquina lleva 25 min libre o terminada y tiene pedidos esperando, avisa por Telegram con lo que sigue.
- **Alexa** responde lo que falta con lo que dice la impresora.
- El puente se actualiza solo (revisa cada hora); el arranque de la PC o del celu lo vuelve a levantar.
- **Mantenimiento con horas reales**: cada impresión que termina o se cancela suma sus segundos reales a la máquina (`segPuente`, desde `segPuenteDesde`), contadas una sola vez. Las horas de mantenimiento usan eso desde que el puente la lee (incluye pruebas y canceladas) y lo estimado por trabajos antes.
- **Vigilancia**: el Apps Script avisa por Telegram si en horario del taller ni la PC ni el celu laten hace más de 15 min, y avisa cuando vuelve. En el celu, con la app Termux:API (F-Droid), el instalador programa un vigilante cada 15 min que levanta el puente si Android cerró Termux. Estado rápido: `GET /api/puente?clave=…`.

### Impresiones programadas
- **Programar** (en la tarjeta de cada impresora conectada): elegís la máquina, un archivo que ya está guardado en ella (el puente manda la lista cada 10 min; "Actualizar lista" la pide al toque, o se escribe el nombre a mano), el pedido (opcional; se sugiere el que se parece al archivo) y la hora. Hay que confirmar que la cama está libre y con filamento.
- Queda en `programadas/<id>` (`estado: pendiente`). Con el latido (cada ~2 min) el puente recibe las de los próximos 20 min y a la hora justa pregunta a `/api/puente` (`accion: reclamar`). Arranca solo si sigue pendiente (no se canceló), no pasaron más de 15 min de la hora, la máquina está libre (o terminada/cancelada) y sin error, y no terminó ninguna impresión después de que confirmaste la cama libre (`maquinas.ultimaFin` > `camaOk`). Si no, queda `salteada` con el motivo.
- La orden es la misma que manda el programa del fabricante: Creality `opGcodeFile: "printprt:<ruta>"` por el puerto 9999; Elegoo método 1020 por MQTT (si pide nivelar, reintenta nivelando). Después espera hasta 2 min a que la máquina pase a preparando/imprimiendo y cuenta cómo le fue (`accion: resultado`): `imprimiendo` (el pedido pasa a imprimiendo en esa máquina, con las piezas de esa placa) o `fallo`.
- Si la máquina termina otra impresión antes de la hora, la tarjeta y la campana piden "Retirá la pieza" → "Cama libre". Sin eso no arranca.
- Avisos: la campana muestra las que no arrancaron (con "Programar de nuevo"); Telegram (Apps Script) avisa si arrancó o por qué no; el parlante avisa si no arrancó. La PC del taller (o el celu de respaldo) tiene que estar prendida.
- **Miniaturas**: cada archivo de la lista muestra la imagen de la pieza que guarda el laminador. El puente la saca de la impresora (Creality: `http://<ip>/downloads/humbnail/<archivo>.png`, 96×96; Elegoo: método MQTT 1045, en base64), la sube una sola vez a Firestore (`miniaturas/<clave>`, vía `accion: "miniaturas"` de `/api/puente`) y en la lista de archivos de la máquina queda la clave (`m`). El Manager las lee solo cuando aparecen en pantalla y las guarda en el aparato. También se ven en la tarjeta de la impresora (lo que está imprimiendo) y en las programadas. En la PC, `miniaturas.json` (junto al puente) anota cuáles ya subió.
- `node puente.mjs --probar` muestra también los archivos que ve en cada impresora. Prueba de punta a punta con impresoras simuladas: ver `impresoras/prueba.mjs` (reglas y API).

### Seguimiento para el cliente (en la página web)
- Botón **Seguimiento** en cada trabajo: abre WhatsApp con el link de world3d.com.bo/seguimiento. Pedido de la web → su link de siempre (`?c=`). Pedido cargado en el Manager → un código propio (`?m=`), el mismo para todos los trabajos del pedido (campo `seguimiento`).
- La página del sitio consulta `/api/seguimiento` (este repo): etapa de cada producto, % real de impresión (puente) y saldo. Nada de teléfonos, notas, costos ni fechas prometidas.
