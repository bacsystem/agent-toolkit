# Guía de cys para empezar

No necesitas saber programar para seguir esta guía. Vamos a hacer juntos un ejemplo: **una bodega que
quiere anotar sus ventas**. Cambia la bodega por tu idea y sigue los mismos pasos.

## Qué es cys

`cys` es un ayudante que construye programas contigo, dentro de Claude Code. Funciona así:

1. **Te pregunta** qué quieres.
2. **Escribe lo que entendió** y te lo enseña.
3. **Lo construye** cuando tú dices que sí.
4. **Lo revisa** y te cuenta qué hizo.

Tú decides. Él trabaja.

## Empieza desde cero

**1. Prepara tu computadora** (solo la primera vez). Necesitas [Claude Code](https://claude.com/claude-code),
[Node](https://nodejs.org) 20 o más nuevo y [Git](https://git-scm.com). Descárgalos de su página e
instálalos como cualquier programa. Node es lo que hace funcionar a `cys`. Git guarda la historia de tu
proyecto.

**2. Abre la terminal.** Es la ventana donde se escriben órdenes. En Mac, busca «Terminal». En Windows,
busca «PowerShell».

**3. Crea una carpeta** para tu proyecto y abre ahí Claude Code. Escribe estas tres líneas:

```
mkdir bodega
cd bodega
claude
```

`mkdir` crea la carpeta, `cd` entra en ella y `claude` abre Claude Code. ¿Ya tienes una carpeta? Escribe
`cd`, un espacio, arrastra la carpeta a la ventana y pulsa Enter. Después escribe `claude`.

**4. Instala `cys`** (solo la primera vez). Escribe esto en Claude Code, línea por línea:

```
/plugin marketplace add bacsystem/agent-toolkit
/plugin install cys@bacsystem
```

Escribe `/exit` para cerrar Claude Code, y `claude` para volver a abrirlo.

**5. Escribe esto y nada más:**

```
/cys:flow
```

¿Te habla en inglés? Contesta en español y seguirá en español.

`cys` verá que la carpeta está vacía y te ofrecerá prepararla. Responde «sí». Aparece tu primer
archivo, `README.md`: es un texto normal con el nombre de tu proyecto.

## Tres formas de empezar

`cys` te preguntará de dónde partes. Elige una:

| Tienes… | Elige | Ejemplo de la bodega |
|---|---|---|
| Algo en la cabeza | **Una idea** | «Quiero anotar las ventas y ver el total del día» |
| Una lista de cosas que la gente necesita | **Historias de usuario** | «Como vendedor quiero anotar una venta para saber cuánto vendí» |
| Una tarea ya escrita en GitHub | **Un issue** | `#67` |

GitHub es una página donde se guardan proyectos. Un issue es una tarea apuntada ahí. No es obligatorio
usar GitHub. Si quieres usarlo, crea una cuenta y di: «sube este proyecto a GitHub y guíame».

Para empezar desde un issue hace falta un programa más, [gh](https://cli.github.com), que conecta tu
computadora con GitHub. Instálalo y escribe `gh auth login` en la terminal. Solo se hace una vez.

**¿No sabes cuál? Elige una idea.**

Cuando ya le tengas confianza, puedes escribirlo todo de una vez. Hazlo dentro de la carpeta de tu
proyecto:

```
/cys:flow quiero anotar las ventas de mi bodega y ver el total del día
/cys:flow Como vendedor quiero anotar una venta para saber cuánto vendí
/cys:flow #67
```

## Qué te va a preguntar

Pregunta una cosa cada vez. Si no sabes algo, responde «no lo sé»: también vale.

**Si empiezas con una idea:**

| cys pregunta | Tú respondes, por ejemplo |
|---|---|
| ¿Qué hace? | Anota cada venta de la bodega y suma el total del día |
| ¿Quién lo usa? | Solo yo, desde el celular |
| ¿Para qué? | Para no sumar a mano |
| ¿Qué no incluye? | No imprime boletas |

**Si empiezas con historias:**

| cys pregunta | Tú respondes, por ejemplo |
|---|---|
| ¿Quién la usa, qué quiere y para qué? | Como vendedor quiero anotar una venta para saber cuánto vendí |
| ¿Cómo sabremos que funciona? | Guardo una venta de 20 y aparece en la lista |
| ¿Añadimos otra historia o empezamos? | «Añade otra: …», una cada vez. Cuando no queden más, «empezamos» |

**Si empiezas con un issue:** solo te pide el número y si quieres añadir una nota.

**Antes de guardar, siempre:**

| cys pregunta | Tú respondes, por ejemplo |
|---|---|
| ¿Desde qué rama parto? | La que te sugiera. Casi siempre es `main` |
| ¿Cómo llamo a la rama? | La que tú sugieres |
| ¿Está bien este archivo? | «Sí», o qué cambiar |

Una rama es una copia de trabajo: lo que ya funciona no se toca. La principal se llama `main`.

**Después, para construirlo:**

1. **El diseño.** `cys` escribe qué va a construir. Léelo con calma: todo lo demás sale de ahí. Si está
   bien, responde «apruebo». Si no, di qué cambiar.
2. **El plan.** Es la lista de tareas. Responde igual.
3. **El modo.** Es la forma de trabajar:

   | Modo | Cuándo | Qué pasa |
   |---|---|---|
   | **Ligero** | Casi siempre. Si dudas, elige este | Trabaja paso a paso, delante de ti |
   | **Paralelo** | Trabajos grandes, de 5 tareas o más | Varios ayudantes a la vez. Gasta unas 5 veces más tokens |

   Los tokens son lo que gasta Claude al trabajar, de tu plan o de tu dinero. El modo no se puede cambiar a
   mitad del trabajo.
4. **Solo en paralelo: permiso para unir el trabajo.** Un «sí» no basta. Copia esta frase y cambia los
   nombres de las ramas por los que te muestre `cys`. «Mergear» es unir:

   > Autorizo mergear de `task-1` a `task-6` en `feature/registrar-venta`

**Al terminar,** `cys` te cuenta qué hizo, qué probó y qué quedó pendiente. Para verlo funcionar,
pregunta: «¿cómo lo abro y lo pruebo?».

## Qué carpetas aparecen

`cys` guarda lo que hablaron en archivos de texto dentro de tu proyecto. Puedes abrirlos cuando quieras.

| Carpeta | Qué guarda | Ejemplo |
|---|---|---|
| `docs/cys/ideas/` | Tu idea, con tus respuestas | `ventas-de-la-bodega.md` |
| `docs/cys/stories/` | Tus historias, una por archivo | `01-registrar-venta.md` |
| `docs/cys/issues/` | El enlace al issue y tus notas | `67-total-del-dia.md` |
| `docs/cys/specs/` | El diseño que aprobaste | |
| `docs/cys/plans/` | La lista de tareas | |
| `.cys/` | Notas de trabajo de `cys`. Lo pendiente está en `pending.md` | |

De las tres primeras solo aparece la que usas.

## Sigue con la segunda historia

Imagina que diste dos historias: «anotar una venta» y «ver el total del día». `cys` guarda las dos y
construye **solo la primera**. Para seguir con la segunda:

1. **Une la primera a tu proyecto.** Si usas GitHub, pide «crea el PR»: es la propuesta con los cambios.
   Entra en la página del PR y pulsa **Merge**, que significa unir. Después di: «cambia a main y actualiza»,
   para traer esos cambios a tu computadora.
   Si no usas GitHub, di: «une esta rama a main y cámbiate a main».
2. **Empieza la segunda:**

   ```
   /cys:flow docs/cys/stories/02-ver-total-del-dia.md
   ```

¿No recuerdas cuál sigue? Escribe `/cys:guide ¿qué me falta?`

## Corrige algo

Dilo con tus palabras. No hay que aprender ninguna orden.

| Quiero… | Escribo |
|---|---|
| Cambiar el diseño antes de construir | «En el diseño, la venta también debe guardar la hora» |
| Que revise el diseño o el plan | «Revisa el diseño: dime qué falta o no está claro. No cambies nada» |
| Cambiar algo mientras construye | «Para. Quiero cambiar esto en el plan: …» y después `/cys:run-plan` |
| Cambiar un programa ya terminado | `/cys:flow quiero que cada venta guarde la hora` |

**Ojo al cambiar el plan mientras construye:** una tarea ya terminada no se repite, aunque cambies su
texto. Si el cambio la toca, di: «añade una tarea nueva al final y no cambies los números de las demás».

## Si algo falla

| Qué pasó | Qué hago |
|---|---|
| Se cerró todo a la mitad | Abre Claude Code en tu carpeta y escribe `/cys:run-plan`. Si te pregunta qué plan, di «el que se cortó». Lo terminado no se repite |
| Dice que el trabajo anterior puede seguir vivo | Es porque se cerró hace poco. Si ya no hay nada abierto, di «sigue adelante» |
| Dice que Git no sabe quién eres | Copia en la terminal las dos órdenes que te muestra, con tu nombre y tu correo, y repite `/cys:flow` |
| Se cerró antes de empezar a construir | Escribe `/cys:guide ¿qué me falta?` y te dirá cómo seguir |
| Dice que hay cambios sin guardar | Di «guarda mis cambios con un commit» y repite |
| Dice que la carpeta tiene archivos, pero no Git | Di «prepara Git en esta carpeta y enséñame qué vas a guardar» |
| Una tarea falló | Pregunta «¿por qué falló y qué hago?» |
| Te pide permiso para algo que no entiendes | Pregunta «¿qué es esto y qué pasa si digo que no?» |
| Estoy perdido | Escribe `/cys:guide ¿qué hago ahora?` |

## Palabras nuevas

| Palabra | Qué significa |
|---|---|
| Rama | Una copia de trabajo. Lo que ya funciona no se toca |
| Commit | Un punto guardado al que puedes volver |
| Issue | Una tarea apuntada en GitHub |
| PR | Una propuesta: «estos son mis cambios, ¿los unimos?» |
| Merge | Unir los cambios a tu proyecto. Siempre lo decides tú |
| Historia de usuario | Quién necesita algo, qué necesita y para qué |
| Agente | Un ayudante que hace una tarea |

¿Quieres todos los detalles técnicos? Están en el [README](README.md).
