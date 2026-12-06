import type { ComponentProps } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export function DashboardContainer({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('mx-auto w-full max-w-360 px-4 sm:px-gutter', className)} {...props} />
}

export interface DashboardNavItem<Id extends string> {
  id: Id
  label: string
  subtitle: string
  icon: LucideIcon
}

export function DashboardNav<Id extends string>({
  items,
  active,
  onSelect,
  label = 'Dashboard views',
}: {
  items: readonly DashboardNavItem<Id>[]
  active: Id
  onSelect: (id: Id) => void
  label?: string
}) {
  return (
    <nav aria-label={label} className="border-y border-border py-2">
      <ul className="grid grid-cols-2 gap-1.5 min-[440px]:grid-cols-3 lg:grid-cols-6">
        {items.map(({ id, label, icon: Icon }) => (
          <li key={id}>
            <button
              type="button"
              aria-current={active === id ? 'page' : undefined}
              onClick={() => onSelect(id)}
              className={cn(
                'flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-field px-2.5 py-1.5 text-left text-caption font-label transition-colors',
                active === id
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
