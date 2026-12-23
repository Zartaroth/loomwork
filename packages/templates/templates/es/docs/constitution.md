# Constitución de {{projectName}}

*Última revisión: {{date}}.*

## Propósito

*Explica en pocas líneas para qué sirve {{projectName}} y en qué no debe
convertirse nunca. Todo lo que sigue está al servicio de este propósito.*

Los principios que siguen no son negociables. Un cambio que rompa uno se
rechaza en la revisión, por útil que parezca. Los agentes que trabajan en
{{projectName}} leen este archivo antes de cambiar nada.

## Principios

*Numera cada principio, mantenlo corto y comprobable, e indica qué mira quien
revisa para hacerlo cumplir. Los tres siguientes son ejemplos: consérvalos,
reescríbelos o sustitúyelos.*

### I. Calidad

*Ejemplo.* El código es pequeño, se nombra por lo que hace y se organiza por
funcionalidad. Un cambio no está terminado mientras falle el lint o la
comprobación de tipos.

*Se hace cumplir con:* `<comando o regla de revisión>`.

### II. Pruebas

*Ejemplo.* Todo error tiene una prueba de regresión y toda funcionalidad tiene
pruebas de aceptación, escritas antes que el código. Nunca se debilita ni se
omite una prueba para que un cambio pase.

*Se hace cumplir con:* `<comando o regla de revisión>`.

### III. Seguridad

*Ejemplo.* Los secretos nunca viven en el repositorio, la entrada externa se
valida en la frontera y las dependencias se añaden con criterio.

*Se hace cumplir con:* `<comando o regla de revisión>`.

### IV. `<Tu principio>`

*Añade los que el proyecto necesite, y no más de los que pueda hacer cumplir.*

## Cómo se enmienda esta constitución

Solo el Owner cambia este archivo, o aprueba un cambio que haya redactado un
agente. Una enmienda es una pull request que indica qué principio cambia y por
qué, registra la decisión en un ADR dentro de
[`docs/decisions/`](decisions/README.md) y actualiza la fecha de revisión de
arriba. Los principios están numerados y nunca se renumeran: uno eliminado
permanece en la lista como *retirado*.
