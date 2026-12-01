#!/usr/bin/env node
/**
 * Convierte los bancos de preguntas GIFT (banco-preguntas/**\/*.gift) a JSON
 * para el componente <Quiz>. Salida: static/quiz/<nombre-del-banco>.json
 *
 * Subconjunto de GIFT soportado (compatible con Moodle):
 *   - Opción única:      =correcta ~incorrecta ~incorrecta
 *   - Opción múltiple:   ~%50%correcta ~%50%correcta ~%-100%incorrecta
 *   - Respuesta corta:   =respuesta1 =respuesta2
 *   - Verdadero/Falso:   {T} / {F}
 *   - Retroalimentación general: ####explicación (al final del bloque)
 *   - Formato del enunciado: [markdown] (también [html] / [plain], se tratan como texto)
 * Caracteres especiales (~ = # { } : \) se escapan con "\" como en GIFT estándar.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcDir = path.join(root, 'banco-preguntas');
const outDir = path.join(root, 'static', 'quiz');

class GiftError extends Error {}

async function listGiftFiles(dir) {
  const results = [];
  let entries;
  try {
    entries = await fs.readdir(dir, {withFileTypes: true});
  } catch {
    return results;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await listGiftFiles(full)));
    } else if (entry.isFile() && entry.name.endsWith('.gift')) {
      results.push(full);
    }
  }
  return results.sort();
}

/** Índice de la primera aparición de `target` no escapada con "\". */
function indexOfUnescaped(s, target, from = 0) {
  for (let i = from; i < s.length; i++) {
    if (s[i] === '\\') {
      i++;
      continue;
    }
    if (s.startsWith(target, i)) {
      return i;
    }
  }
  return -1;
}

function unescapeGift(s) {
  return s.replace(/\\([\s\S])/g, (_, c) => (c === 'n' ? '\n' : c));
}

function stripComments(source) {
  return source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !line.startsWith('//'))
    .join('\n');
}

function parseAnswers(rawBody, where) {
  let body = rawBody;
  let feedback = '';

  const g = indexOfUnescaped(body, '####');
  if (g >= 0) {
    feedback = unescapeGift(body.slice(g + 4).trim());
    body = body.slice(0, g);
  }

  const trimmed = body.trim();

  if (/^(T|F|TRUE|FALSE)$/i.test(trimmed)) {
    const isTrue = /^T/i.test(trimmed);
    return {
      type: 'single',
      shuffle: false,
      options: [
        {text: 'Verdadero', correct: isTrue},
        {text: 'Falso', correct: !isTrue},
      ],
      answers: [],
      feedback,
    };
  }
  if (trimmed === '') {
    throw new GiftError(`${where}: preguntas de redacción (cuerpo vacío) no soportadas`);
  }
  if (trimmed.startsWith('#')) {
    throw new GiftError(`${where}: preguntas numéricas no soportadas`);
  }

  // Posiciones de los marcadores "=" y "~" no escapados
  const markers = [];
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\\') {
      i++;
      continue;
    }
    if (body[i] === '=' || body[i] === '~') {
      markers.push(i);
    }
  }
  if (markers.length === 0) {
    throw new GiftError(`${where}: no se encontró ninguna opción (= o ~)`);
  }
  if (body.slice(0, markers[0]).trim() !== '') {
    throw new GiftError(`${where}: texto inesperado antes de la primera opción`);
  }

  const opts = markers.map((start, idx) => {
    const end = idx + 1 < markers.length ? markers[idx + 1] : body.length;
    const kind = body[start];
    let rest = body.slice(start + 1, end);
    let weight = kind === '=' ? 100 : 0;
    const w = /^\s*%(-?\d+(?:\.\d+)?)%/.exec(rest);
    if (w) {
      weight = parseFloat(w[1]);
      rest = rest.slice(w[0].length);
    }
    const hash = indexOfUnescaped(rest, '#');
    if (hash >= 0) {
      rest = rest.slice(0, hash); // retroalimentación por opción: se ignora
    }
    return {kind, weight, text: unescapeGift(rest.trim())};
  });

  if (opts.some((o) => o.text === '')) {
    throw new GiftError(`${where}: hay una opción vacía`);
  }

  // Sin "~": respuesta corta (todas las "=" son válidas)
  if (!opts.some((o) => o.kind === '~')) {
    // Solo hay emparejamiento si todas las opciones "=" llevan "->"
    // (en opciones con "~" una flecha de lambda es texto normal)
    if (opts.every((o) => o.text.includes('->'))) {
      throw new GiftError(`${where}: preguntas de emparejamiento no soportadas`);
    }
    return {
      type: 'short',
      options: [],
      answers: opts.map((o) => o.text),
      feedback,
    };
  }

  const options = opts.map((o) => ({text: o.text, correct: o.weight > 0}));
  const nCorrect = options.filter((o) => o.correct).length;
  if (nCorrect === 0) {
    throw new GiftError(`${where}: ninguna opción es correcta`);
  }
  if (nCorrect > 1) {
    const sum = opts.filter((o) => o.weight > 0).reduce((acc, o) => acc + o.weight, 0);
    if (Math.abs(sum - 100) > 1) {
      throw new GiftError(
        `${where}: los pesos positivos suman ${sum}, deben sumar 100 (Moodle lo exige)`,
      );
    }
  }

  return {
    type: nCorrect === 1 ? 'single' : 'multiple',
    options,
    answers: [],
    feedback,
  };
}

function parseGift(source, bank) {
  const src = stripComments(source);
  const questions = [];
  const ids = new Set();
  let pos = 0;

  while (true) {
    while (pos < src.length && /\s/.test(src[pos])) {
      pos++;
    }
    if (pos >= src.length) {
      break;
    }

    const n = questions.length + 1;
    let id = `${bank}-${n}`;
    if (src.startsWith('::', pos)) {
      const end = src.indexOf('::', pos + 2);
      if (end < 0) {
        throw new GiftError(`${bank} #${n}: título "::" sin cerrar`);
      }
      id = src.slice(pos + 2, end).trim() || id;
      pos = end + 2;
    }
    const where = `${bank} (${id})`;

    const open = indexOfUnescaped(src, '{', pos);
    if (open < 0) {
      throw new GiftError(`${where}: falta "{" con las respuestas`);
    }
    const close = indexOfUnescaped(src, '}', open + 1);
    if (close < 0) {
      throw new GiftError(`${where}: falta "}" de cierre (¿llaves de código sin escapar?)`);
    }

    let rawText = src.slice(pos, open).trim();
    rawText = rawText.replace(/^\[(html|markdown|plain|moodle)\]/i, '').trim();
    const text = unescapeGift(rawText);
    if (!text) {
      throw new GiftError(`${where}: enunciado vacío`);
    }

    const answers = parseAnswers(src.slice(open + 1, close), where);
    pos = close + 1;

    if (ids.has(id)) {
      throw new GiftError(`${where}: id duplicado`);
    }
    ids.add(id);
    questions.push({id, text, ...answers});
  }

  return questions;
}

async function main() {
  const files = await listGiftFiles(srcDir);
  if (files.length === 0) {
    console.log('→ No hay bancos de preguntas (banco-preguntas/**/*.gift).');
  }

  await fs.rm(outDir, {recursive: true, force: true});
  await fs.mkdir(outDir, {recursive: true});

  const banks = new Map();
  let failed = false;

  for (const file of files) {
    const bank = path.basename(file, '.gift');
    try {
      if (banks.has(bank)) {
        throw new GiftError(`${bank}: nombre de banco duplicado (${banks.get(bank)})`);
      }
      const questions = parseGift(await fs.readFile(file, 'utf8'), bank);
      banks.set(bank, path.relative(root, file));
      await fs.writeFile(path.join(outDir, `${bank}.json`), JSON.stringify(questions));
      console.log(`→ ${bank}: ${questions.length} preguntas`);
    } catch (err) {
      if (!(err instanceof GiftError)) {
        throw err;
      }
      failed = true;
      console.error(`✗ ${path.relative(root, file)}: ${err.message}`);
    }
  }

  if (failed) {
    process.exit(1);
  }
}

main();
