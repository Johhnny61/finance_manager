/**
 * Карта файла:
 * - VoiceAssignPanel — микрофон Web Speech API (ru-RU) и текстовый fallback
 * - по финальной фразе вызывает onCommand, показывает лоадер и ошибки,
 *   не теряя текущее распределение при неудаче
 */

import { Keyboard, Loader2, Mic, MicOff, Send } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { triggerHaptic } from '@/lib/haptics'
import { cn } from '@/shared/lib/cn'

interface VoiceAssignPanelProps {
  disabled?: boolean
  onCommand: (command: string) => Promise<void>
}

const SPEECH_ERRORS: Record<string, string> = {
  'not-allowed': 'Разрешите доступ к микрофону в настройках браузера',
  'service-not-allowed': 'Голосовой ввод недоступен в этом браузере',
  'no-speech': 'Речь не распознана — попробуйте ещё раз',
  network: 'Нет связи с сервисом распознавания речи',
}

export function VoiceAssignPanel({ disabled = false, onCommand }: VoiceAssignPanelProps) {
  const speechSupported = useMemo(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.SpeechRecognition ?? window.webkitSpeechRecognition),
    [],
  )

  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [textOpen, setTextOpen] = useState(() => !speechSupported)
  const [text, setText] = useState('')

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const transcriptRef = useRef('')
  const interimRef = useRef('')
  const mountedRef = useRef(true)
  const onCommandRef = useRef(onCommand)

  useEffect(() => {
    onCommandRef.current = onCommand
  }, [onCommand])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      recognitionRef.current?.abort()
      recognitionRef.current = null
    }
  }, [])

  const runCommand = async (command: string) => {
    const trimmed = command.trim()
    if (!trimmed) {
      setError('Не удалось распознать команду. Скажите или напишите, кто что взял.')
      return
    }

    setBusy(true)
    setError(null)

    try {
      await onCommandRef.current(trimmed)
      if (!mountedRef.current) {
        return
      }
      setText('')
      setTextOpen(false)
    } catch (cause) {
      if (!mountedRef.current) {
        return
      }
      setError(
        cause instanceof Error
          ? cause.message
          : 'Не удалось распределить позиции. Попробуйте ещё раз.',
      )
    } finally {
      if (mountedRef.current) {
        setBusy(false)
      }
    }
  }

  const startListening = () => {
    if (listening || busy || disabled) {
      return
    }

    const SpeechRecognitionCtor =
      window.SpeechRecognition ?? window.webkitSpeechRecognition
    if (!SpeechRecognitionCtor) {
      setTextOpen(true)
      setError('Голосовой ввод не поддерживается — напишите команду текстом.')
      return
    }

    const recognition = new SpeechRecognitionCtor()
    recognition.lang = 'ru-RU'
    recognition.continuous = false
    recognition.interimResults = true
    recognition.maxAlternatives = 1

    transcriptRef.current = ''
    interimRef.current = ''
    setInterim('')
    setError(null)

    recognition.onstart = () => {
      if (mountedRef.current) {
        setListening(true)
      }
    }

    recognition.onresult = (event) => {
      let finalText = ''
      let interimText = ''
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index]
        if (!result) {
          continue
        }
        const alternative = result[0]
        if (!alternative?.transcript) {
          continue
        }
        if (result.isFinal) {
          finalText += ` ${alternative.transcript}`
        } else {
          interimText += ` ${alternative.transcript}`
        }
      }

      transcriptRef.current = finalText.trim()
      interimRef.current = interimText.trim()
      if (mountedRef.current) {
        setInterim(interimRef.current)
      }
    }

    recognition.onerror = (event) => {
      transcriptRef.current = ''
      interimRef.current = ''
      if (!mountedRef.current) {
        return
      }
      setError(SPEECH_ERRORS[event.error] ?? 'Не удалось распознать речь')
      setListening(false)
      setInterim('')
    }

    recognition.onend = () => {
      if (!mountedRef.current) {
        return
      }
      setListening(false)
      setInterim('')
      recognitionRef.current = null

      const command = (transcriptRef.current || interimRef.current).trim()
      transcriptRef.current = ''
      interimRef.current = ''
      if (command) {
        void runCommand(command)
      }
    }

    recognitionRef.current = recognition
    try {
      recognition.start()
      triggerHaptic('selection')
    } catch {
      setError('Не удалось запустить микрофон')
      setListening(false)
    }
  }

  const toggleListening = () => {
    if (listening) {
      recognitionRef.current?.stop()
      return
    }
    startListening()
  }

  const submitText = () => {
    if (busy || disabled || !text.trim()) {
      return
    }
    void runCommand(text)
  }

  return (
    <div className="rounded-3xl bg-zinc-900 p-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={toggleListening}
          disabled={disabled || busy}
          aria-label={listening ? 'Остановить запись' : 'Голосовая команда'}
          aria-pressed={listening}
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-[transform,background-color] duration-150 active:scale-[0.95] disabled:opacity-40',
            listening
              ? 'animate-pulse bg-red-500 text-white'
              : 'bg-zinc-800 text-zinc-200',
          )}
        >
          {listening ? <MicOff size={19} /> : <Mic size={19} />}
        </button>

        <button
          type="button"
          onClick={() => setTextOpen((current) => !current)}
          disabled={disabled || busy}
          aria-label="Написать команду текстом"
          aria-pressed={textOpen}
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-[transform,background-color] duration-150 active:scale-[0.95] disabled:opacity-40',
            textOpen ? 'bg-white text-black' : 'bg-zinc-800 text-zinc-400',
          )}
        >
          <Keyboard size={19} />
        </button>

        <div className="min-w-0 flex-1">
          {busy ? (
            <p className="flex items-center gap-2 text-[13px] text-zinc-300">
              <Loader2 size={15} className="shrink-0 animate-spin" />
              AI распределяет…
            </p>
          ) : listening ? (
            <p className="text-[13px] font-medium text-red-300">
              Слушаю… говорите, кто что взял
            </p>
          ) : (
            <p className="text-[12px] leading-snug text-zinc-500">
              Голосом: «Азамат пил кофе, Айгерим салат, лепёшки на всех»
            </p>
          )}
        </div>
      </div>

      {interim ? (
        <p className="mt-2 rounded-2xl bg-black/25 px-3 py-2 text-[12px] italic text-zinc-300">
          «{interim}»
        </p>
      ) : null}

      {textOpen ? (
        <div className="mt-2 flex items-end gap-2">
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={2}
            maxLength={1000}
            placeholder="Например: Азамат пил кофе и ел плов, Айгерим взяла салат, а лепёшки подели на всех"
            className="min-h-16 flex-1 resize-none rounded-2xl bg-zinc-800 px-3 py-2 text-[14px] leading-snug text-white outline-none placeholder:text-zinc-600"
          />
          <button
            type="button"
            onClick={submitText}
            disabled={busy || disabled || !text.trim()}
            aria-label="Отправить команду"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-black transition-transform duration-150 active:scale-[0.95] disabled:opacity-40"
          >
            <Send size={18} />
          </button>
        </div>
      ) : null}

      {!speechSupported ? (
        <p className="mt-2 text-[11px] text-amber-300/80">
          Голосовой ввод не поддерживается — напишите команду текстом.
        </p>
      ) : null}

      {error ? (
        <p className="mt-2 rounded-2xl bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  )
}
