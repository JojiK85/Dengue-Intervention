import { useId, type ComponentProps } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export function SelectField({
  label,
  className,
  children,
  ...props
}: ComponentProps<'select'> & { label: string }) {
  const id = useId()
  const fieldId = props.id ?? id

  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <label htmlFor={fieldId} className="block text-caption font-heading text-muted-foreground">
        {label}
      </label>
      <div className="relative">
        <select
          {...props}
          id={fieldId}
          className="min-h-11 w-full appearance-none rounded-field border border-border bg-field py-2 pr-10 pl-3 text-control"
        >
          {children}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    </div>
  )
}
