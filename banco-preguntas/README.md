# Banco de preguntas

Preguntas de autoevaluación para los apuntes, en formato **GIFT** (importable directamente en Moodle).
Este directorio **no se publica** en la web: solo se genera un JSON (`static/quiz/*.json`) que carga el componente `<Quiz>` al abrir el test.

## Estructura

```
banco-preguntas/android/<nombre-banco>.gift
```

El nombre del fichero (sin `.gift`) es el identificador que se usa en el MDX:

```mdx
import Quiz from '@site/src/components/Quiz';

## Test de autoevaluación

<Quiz bank="61-corrutinas" count={10} />
```

`count` es el número de preguntas por intento (se sortean al azar del banco). Conviene que el banco tenga unas 30 preguntas.
El JSON se regenera con `npm run generate:quizzes` (también al hacer `npm start` y `npm run build`).

## Tipos de pregunta

```gift
// Opción única (una "=" y el resto "~")
::id-unico::[markdown]¿Qué devuelve `launch`?{
=Un `Job`
~Un `Deferred<T>`
~Unit
####Explicación que se muestra tras responder.
}

// Opción múltiple (pesos que sumen 100; los incorrectos con peso negativo)
::otro-id::[markdown]¿Cuáles son dispatchers?{
~%50%`Dispatchers.IO`
~%50%`Dispatchers.Default`
~%-100%`Dispatchers.Network`
}

// Respuesta corta (todas las "=" son válidas; se ignoran mayúsculas, tildes y espacios extra)
::corta::[markdown]Palabra clave para funciones de suspensión:{
=suspend
}

// Verdadero / Falso
::vf::[markdown]`runBlocking` bloquea el hilo.{T}
```

## Reglas importantes

- Cada pregunta lleva un **id único** dentro del fichero (`::id::`).
- Usa `[markdown]` para poder poner `código` y bloques ```` ```kotlin ````.
- **Escapa con `\`** los caracteres especiales de GIFT: `~ = # { } :` y `\`. Esto incluye el código dentro de los bloques (`\{`, `\}`, `\=`, `\:`...).
- **No pongas líneas en blanco** dentro de los bloques de código ni líneas que empiecen por `//` en la columna 0 (Moodle las trata como separador / comentario).
- No están soportadas las preguntas de emparejamiento, numéricas ni de redacción.
- Si algo está mal, `npm run generate:quizzes` falla indicando banco y pregunta.
