import { useId } from 'react'
import {
  CHALLENGES,
  COMPREHENSION,
  DEVICE_USE,
  DIFFICULTY_MAX,
  DIFFICULTY_MIN,
  EFFORT,
  ENVIRONMENTS,
  INTENDED_SPEAKERS,
  LISTENING_TARGETS,
  REPETITION,
  TEXT_MAX_LENGTH,
  type Feedback,
} from '../types/feedback.ts'
import { answeredCount, setNoChallenges, textAnswer, toggleChallenge, withField } from './feedbackEdits.ts'
import {
  CHALLENGE_LABELS,
  COMPREHENSION_LABELS,
  DEVICE_USE_LABELS,
  EFFORT_LABELS,
  ENVIRONMENT_LABELS,
  INTENDED_SPEAKERS_LABELS,
  LISTENING_TARGET_LABELS,
  REPETITION_LABELS,
} from './feedbackLabels.ts'

// The divider sits on a wrapper: on a <fieldset>, the browser draws the legend inside the top border.
const fieldset = 'mt-6 border-t border-stone-200 pt-4'
const legend = 'font-semibold'
const optionRow = 'mt-2 flex flex-wrap gap-x-5 gap-y-2'
const option = 'flex min-h-11 items-center gap-2'
const input = 'mt-1 w-full rounded-md border border-stone-400 bg-white px-3 py-2 focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-teal-700'
const clearButton = 'mt-2 text-base text-teal-800 underline underline-offset-2 hover:text-teal-900 focus-visible:outline-3 focus-visible:outline-teal-700'

/** Returns the answer to unanswered. Shown only once the question has an answer. */
function ClearAnswer({ shown, onClear, what }: { shown: boolean; onClear: () => void; what: string }) {
  if (!shown) return null
  return (
    <button type="button" onClick={onClear} className={clearButton}>
      Clear answer<span className="sr-only"> to “{what}”</span>
    </button>
  )
}

interface ChoiceProps<T extends string> {
  question: string
  hint?: string
  options: readonly T[]
  labels: Record<T, string>
  value: T | null
  onChange: (value: T | null) => void
}

/** One-answer question as radio buttons; unanswered until chosen, and can be cleared again. */
function Choice<T extends string>({ question, hint, options, labels, value, onChange }: ChoiceProps<T>) {
  const name = useId()
  return (
    <div className={fieldset}>
      <fieldset aria-describedby={hint ? `${name}-hint` : undefined}>
      <legend className={legend}>{question}</legend>
      {hint && (
        <p id={`${name}-hint`} className="text-base text-stone-600">
          {hint}
        </p>
      )}
      <div className={optionRow}>
        {options.map((o) => (
          <label key={o} className={option}>
            <input type="radio" name={name} value={o} checked={value === o} onChange={() => onChange(o)} className="size-5 accent-teal-700" />
            {labels[o]}
          </label>
        ))}
      </div>
      <ClearAnswer shown={value !== null} onClear={() => onChange(null)} what={question} />
    </fieldset>
      </div>
  )
}

function TextAnswer(props: {
  label: string
  value: string | null
  multiline?: boolean
  onChange: (value: string | null) => void
}) {
  const id = useId()
  const common = {
    id,
    value: props.value ?? '',
    maxLength: TEXT_MAX_LENGTH,
    className: input,
  }
  return (
    <div className={fieldset}>
      <label htmlFor={id} className={legend}>
        {props.label}
      </label>
      {props.multiline ? (
        <textarea {...common} rows={3} onChange={(e) => props.onChange(textAnswer(e.target.value))} />
      ) : (
        <input {...common} type="text" onChange={(e) => props.onChange(textAnswer(e.target.value))} />
      )}
    </div>
  )
}

export interface FeedbackFormProps {
  feedback: Feedback
  onChange: (feedback: Feedback) => void
  /** Shown as the hint for the date field: when capture started, in local time. */
  recordedStart: string
}

/**
 * Listening feedback (PRD §5 F5). Every question is optional and can be left or returned to
 * unanswered; the form only reports changes, the page decides when to save.
 */
export function FeedbackForm({ feedback: f, onChange, recordedStart }: FeedbackFormProps) {
  const ids = useId()
  const set = <K extends keyof Feedback>(key: K) => (value: Feedback[K]) => onChange(withField(f, key, value))
  const { answered, total } = answeredCount(f)
  const noChallenges = f.challenges !== null && f.challenges.length === 0

  return (
    <section aria-labelledby={`${ids}-heading`} className="mt-10">
      <h2 id={`${ids}-heading`} className="text-2xl font-semibold">
        How was listening?
      </h2>
      <p className="mt-1 text-stone-700">
        Every question is optional. Skip anything you'd rather not answer, and change your answers later.{' '}
        <span className="text-stone-600">
          {answered} of {total} answered.
        </span>
      </p>

      <TextAnswer label="Title (optional)" value={f.title} onChange={set('title')} />

      <div className={fieldset}>
        <label htmlFor={`${ids}-when`} className={legend}>
          When was this? (optional)
        </label>
        <p id={`${ids}-when-hint`} className="text-base text-stone-600">
          Leave empty to use when recording started: {recordedStart}.
        </p>
        <input
          id={`${ids}-when`}
          type="datetime-local"
          aria-describedby={`${ids}-when-hint`}
          value={f.occurredAt ?? ''}
          onChange={(e) => set('occurredAt')(e.target.value === '' ? null : e.target.value.slice(0, 16))}
          className={`${input} sm:w-auto`}
        />
      </div>

      <Choice question="Where were you?" options={ENVIRONMENTS} labels={ENVIRONMENT_LABELS} value={f.environment} onChange={set('environment')} />

      <div className={fieldset}>
      <fieldset aria-describedby={`${ids}-difficulty-hint`}>
        <legend className={legend}>How difficult was listening?</legend>
        <p id={`${ids}-difficulty-hint`} className="text-base text-stone-600">
          1 is very easy, 10 is very difficult.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {Array.from({ length: DIFFICULTY_MAX - DIFFICULTY_MIN + 1 }, (_, i) => DIFFICULTY_MIN + i).map((n) => (
            <label
              key={n}
              className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md border border-stone-400 bg-white px-2 has-checked:border-teal-800 has-checked:bg-teal-700 has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-teal-700"
            >
              <input
                type="radio"
                name={`${ids}-difficulty`}
                value={n}
                checked={f.difficulty === n}
                onChange={() => set('difficulty')(n)}
                className="sr-only"
              />
              {n}
              {n === DIFFICULTY_MIN && <span className="sr-only">, very easy</span>}
              {n === DIFFICULTY_MAX && <span className="sr-only">, very difficult</span>}
            </label>
          ))}
        </div>
        <ClearAnswer shown={f.difficulty !== null} onClear={() => set('difficulty')(null)} what="How difficult was listening?" />
      </fieldset>
      </div>

      <Choice
        question="What were you trying to listen to?"
        options={LISTENING_TARGETS}
        labels={LISTENING_TARGET_LABELS}
        value={f.listeningTarget}
        onChange={set('listeningTarget')}
      />

      <div className={fieldset}>
      <fieldset>
        <legend className={legend}>What made it hard? Choose any.</legend>
        <div className={optionRow}>
          {CHALLENGES.map((c) => (
            <label key={c} className={option}>
              <input
                type="checkbox"
                checked={f.challenges?.includes(c) ?? false}
                onChange={(e) => set('challenges')(toggleChallenge(f.challenges, c, e.target.checked))}
                className="size-5 accent-teal-700"
              />
              {CHALLENGE_LABELS[c]}
            </label>
          ))}
          <label className={option}>
            <input
              type="checkbox"
              checked={noChallenges}
              onChange={(e) => set('challenges')(setNoChallenges(e.target.checked))}
              className="size-5 accent-teal-700"
            />
            None of these
          </label>
        </div>
      </fieldset>
      </div>

      <Choice
        question="Did you often ask people to repeat themselves?"
        options={REPETITION}
        labels={REPETITION_LABELS}
        value={f.askedForRepetition}
        onChange={set('askedForRepetition')}
      />

      <TextAnswer label="What helped, if anything? (optional)" value={f.whatHelped} multiline onChange={set('whatHelped')} />

      <Choice
        question="How much did you understand?"
        options={COMPREHENSION}
        labels={COMPREHENSION_LABELS}
        value={f.comprehension}
        onChange={set('comprehension')}
      />
      <Choice question="How much effort did listening take?" options={EFFORT} labels={EFFORT_LABELS} value={f.effort} onChange={set('effort')} />
      <Choice
        question="Were you using a hearing device?"
        options={DEVICE_USE}
        labels={DEVICE_USE_LABELS}
        value={f.deviceUse}
        onChange={set('deviceUse')}
      />
      <Choice
        question="How many people were you trying to listen to?"
        options={INTENDED_SPEAKERS}
        labels={INTENDED_SPEAKERS_LABELS}
        value={f.intendedSpeakers}
        onChange={set('intendedSpeakers')}
      />

      <TextAnswer label="Notes (optional)" value={f.notes} multiline onChange={set('notes')} />
      <p className="mt-2 text-base text-stone-600">
        These answers describe your experience. They are not a hearing test or a clinical score.
      </p>
    </section>
  )
}
