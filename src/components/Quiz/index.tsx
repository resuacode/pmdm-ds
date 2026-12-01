import {useEffect, useId, useState, type FormEvent, type ReactNode} from 'react';
import useBaseUrl from '@docusaurus/useBaseUrl';
import CodeBlock from '@theme/CodeBlock';
import clsx from 'clsx';

import styles from './styles.module.css';

type Option = {text: string; correct: boolean};

type Question = {
  id: string;
  type: 'single' | 'multiple' | 'short';
  text: string;
  options: Option[];
  answers: string[];
  feedback: string;
  shuffle?: boolean;
};

type Props = {
  /** Nombre del banco: el fichero banco-preguntas/android/NOMBRE.gift. */
  bank: string;
  /** Número de preguntas por intento. */
  count?: number;
};

/* ---------- Utilidades ---------- */

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function draw(bank: Question[], count: number): Question[] {
  return shuffle(bank)
    .slice(0, count)
    .map((q) =>
      q.type !== 'short' && q.shuffle !== false
        ? {...q, options: shuffle(q.options)}
        : q,
    );
}

function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function evaluate(q: Question, selected: number[], text: string): boolean {
  if (q.type === 'short') {
    const given = normalize(text);
    return q.answers.some((a) => normalize(a) === given);
  }
  const correct = q.options.flatMap((o, i) => (o.correct ? [i] : []));
  return (
    correct.length === selected.length && correct.every((i) => selected.includes(i))
  );
}

/* ---------- Render de texto (markdown mínimo) ---------- */

function Inline({text}: {text: string}): ReactNode {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('`') && part.endsWith('`') && part.length > 1) {
          return <code key={i}>{part.slice(1, -1)}</code>;
        }
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return <strong key={i}>{part.slice(2, -2)}</strong>;
        }
        return part;
      })}
    </>
  );
}

function RichText({text}: {text: string}): ReactNode {
  // split con 2 grupos de captura: [texto, lenguaje, código, texto, ...]
  const chunks = text.split(/```(\w*)\n([\s\S]*?)```/g);
  const nodes: ReactNode[] = [];
  for (let i = 0; i < chunks.length; i += 3) {
    const prose = chunks[i];
    prose
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .forEach((p, k) => {
        nodes.push(
          <p key={`p${i}-${k}`}>
            {p.split('\n').map((line, l) => (
              <span key={l}>
                {l > 0 && <br />}
                <Inline text={line} />
              </span>
            ))}
          </p>,
        );
      });
    if (i + 2 < chunks.length) {
      nodes.push(
        <CodeBlock key={`c${i}`} language={chunks[i + 1] || 'text'}>
          {chunks[i + 2].replace(/\n+$/, '')}
        </CodeBlock>,
      );
    }
  }
  return <div className={styles.richText}>{nodes}</div>;
}

function firstLine(text: string): string {
  const line = text
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('```'));
  return (line ?? text).replace(/[`*]/g, '');
}

/* ---------- Componente ---------- */

export default function Quiz({bank, count = 10}: Props): ReactNode {
  const url = useBaseUrl(`/quiz/${bank}.json`);
  const groupName = useId();

  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [session, setSession] = useState<Question[] | null>(null);
  const [current, setCurrent] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [text, setText] = useState('');
  const [checked, setChecked] = useState(false);
  const [results, setResults] = useState<boolean[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch(url)
      .then((r) => {
        if (!r.ok) {
          throw new Error(String(r.status));
        }
        return r.json();
      })
      .then((data: Question[]) => {
        if (!cancelled) {
          setQuestions(data);
          setStatus(data.length > 0 ? 'ready' : 'error');
        }
      })
      .catch(() => !cancelled && setStatus('error'));
    return () => {
      cancelled = true;
    };
  }, [url]);

  function start() {
    setSession(draw(questions, count));
    setCurrent(0);
    setSelected([]);
    setText('');
    setChecked(false);
    setResults([]);
  }

  const header = <h3 className={styles.title}>Test de autoevaluación</h3>;

  if (status === 'loading') {
    return (
      <div className={styles.card}>
        {header}
        <p>Cargando preguntas…</p>
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className={styles.card}>
        {header}
        <p>No se ha podido cargar el banco de preguntas.</p>
      </div>
    );
  }

  const perAttempt = Math.min(count, questions.length);

  /* Pantalla inicial */
  if (!session) {
    return (
      <div className={styles.card}>
        {header}
        <p>
          Comprueba lo que has aprendido: <strong>{perAttempt} preguntas</strong>{' '}
          aleatorias sobre este apartado. Puedes repetir el test tantas veces como
          quieras; en cada intento saldrán preguntas distintas.
        </p>
        <button type="button" className={styles.primary} onClick={start}>
          Empezar test
        </button>
      </div>
    );
  }

  const total = session.length;

  /* Pantalla final */
  if (current >= total) {
    const score = results.filter(Boolean).length;
    const percent = Math.round((100 * score) / total);
    const tier =
      percent >= 90 ? 'success' : percent >= 50 ? 'warning' : 'danger';
    const message =
      percent >= 90
        ? '¡Excelente! Dominas este apartado.'
        : percent >= 50
          ? 'Bien, pero conviene repasar las preguntas falladas.'
          : 'Repasa el apartado y vuelve a intentarlo.';
    return (
      <div className={styles.card}>
        {header}
        <div className={clsx(styles.summary, styles[`tier_${tier}`])} role="status">
          <p className={styles.score}>
            {score} / {total} <span>aciertos</span>
          </p>
          <p className={styles.percent}>{percent} %</p>
          <div className={styles.bar} aria-hidden="true">
            <div style={{width: `${percent}%`}} />
          </div>
          <p>{message}</p>
        </div>
        <ol className={styles.review}>
          {session.map((q, i) => (
            <li key={q.id} className={results[i] ? styles.ok : styles.ko}>
              <span aria-hidden="true">{results[i] ? '✓' : '✗'}</span>
              <span className={styles.srOnly}>
                {results[i] ? 'Correcta: ' : 'Incorrecta: '}
              </span>
              {firstLine(q.text)}
            </li>
          ))}
        </ol>
        <button type="button" className={styles.primary} onClick={start}>
          Reintentar con preguntas nuevas
        </button>
      </div>
    );
  }

  /* Pregunta en curso */
  const q = session[current];
  const isCorrect = checked ? results[current] : false;
  const canCheck = q.type === 'short' ? text.trim() !== '' : selected.length > 0;

  function toggle(i: number) {
    if (checked) {
      return;
    }
    if (q.type === 'multiple') {
      setSelected((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]));
    } else {
      setSelected([i]);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (checked) {
      return;
    }
    if (canCheck) {
      setResults((prev) => [...prev, evaluate(q, selected, text)]);
      setChecked(true);
    }
  }

  function next() {
    setCurrent((c) => c + 1);
    setSelected([]);
    setText('');
    setChecked(false);
  }

  const legend =
    q.type === 'multiple'
      ? 'Selecciona todas las respuestas correctas'
      : q.type === 'short'
        ? 'Escribe la respuesta'
        : 'Selecciona la respuesta correcta';

  return (
    <div className={styles.card}>
      {header}
      <div className={styles.progress}>
        <span>
          Pregunta {current + 1} de {total}
        </span>
        <span>{results.filter(Boolean).length} aciertos</span>
      </div>
      <div className={styles.bar} aria-hidden="true">
        <div style={{width: `${(100 * current) / total}%`}} />
      </div>

      <form onSubmit={onSubmit}>
        <RichText text={q.text} />

        <fieldset className={styles.fieldset} disabled={checked}>
          <legend className={styles.legend}>{legend}</legend>

          {q.type === 'short' ? (
            <input
              type="text"
              className={clsx(
                styles.input,
                checked && (isCorrect ? styles.inputOk : styles.inputKo),
              )}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-label="Tu respuesta"
            />
          ) : (
            q.options.map((o, i) => {
              const isSel = selected.includes(i);
              const state = checked
                ? o.correct
                  ? styles.optOk
                  : isSel
                    ? styles.optKo
                    : ''
                : '';
              return (
                <label key={i} className={clsx(styles.option, state, isSel && styles.optSel)}>
                  <input
                    type={q.type === 'multiple' ? 'checkbox' : 'radio'}
                    name={groupName}
                    checked={isSel}
                    onChange={() => toggle(i)}
                  />
                  <span>
                    <Inline text={o.text} />
                  </span>
                  {checked && o.correct && <span className={styles.mark} aria-label="correcta">✓</span>}
                  {checked && !o.correct && isSel && (
                    <span className={styles.mark} aria-label="incorrecta">✗</span>
                  )}
                </label>
              );
            })
          )}
        </fieldset>

        <div aria-live="polite">
          {checked && (
            <div className={clsx(styles.feedback, isCorrect ? styles.fbOk : styles.fbKo)}>
              <p className={styles.verdict}>{isCorrect ? '✓ ¡Correcto!' : '✗ Incorrecto'}</p>
              {q.type === 'short' && !isCorrect && (
                <p>
                  Respuesta válida: <code>{q.answers[0]}</code>
                  {q.answers.length > 1 && ' (también: ' + q.answers.slice(1).join(', ') + ')'}
                </p>
              )}
              {q.feedback && <RichText text={q.feedback} />}
            </div>
          )}
        </div>

        <div className={styles.actions}>
          {checked ? (
            <button type="button" className={styles.primary} onClick={next} autoFocus>
              {current + 1 < total ? 'Siguiente pregunta' : 'Ver resultado'}
            </button>
          ) : (
            <button type="submit" className={styles.primary} disabled={!canCheck}>
              Comprobar
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
