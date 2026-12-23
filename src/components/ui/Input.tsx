import { useId, type InputHTMLAttributes } from 'react'
import { inputClass } from './styles'

/** A labelled 16px input; the hint is announced with it. */
export function Input({ label, hint, className = '', ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId()
  return (
    <label className="block text-sm font-medium text-ink">
      {label}
      <input {...props} aria-describedby={hint ? `${id}-hint` : undefined} className={`mt-1 ${inputClass()} ${className}`} />
      {hint && (
        <span id={`${id}-hint`} className="mt-1 block text-sm font-normal text-ink-soft">
          {hint}
        </span>
      )}
    </label>
  )
}
