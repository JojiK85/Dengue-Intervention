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
}: {
  items: readonly DashboardNavItem<Id>[]
  active: Id
  onSelect: (id: Id) => void
}) {
  return (
    <nav aria-label="Dashboard views" className="border-t border-border pt-2">
      <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:flex lg:flex-wrap">
        {items.map(({ id, label, icon: Icon }) => (
          <li key={id}>
            <button
              type="button"
              aria-current={active === id ? 'page' : undefined}
              onClick={() => onSelect(id)}
              className={cn(
                'flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-field px-3 py-2 text-left text-control font-label transition-colors lg:w-auto',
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
