import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Card, CardContent } from './card'

const tones = {
  ice: 'bg-ice',
  aqua: 'bg-aqua',
  lime: 'bg-lime',
  coral: 'bg-coral',
}

export function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
}: {
  label: string
  value: ReactNode
  detail: ReactNode
  icon: LucideIcon
  tone: keyof typeof tones
}) {
  return (
    <Card className="overflow-hidden text-center">
      <div className={cn('grid h-24 place-items-center text-foreground sm:h-28', tones[tone])}>
        <Icon aria-hidden="true" className="size-11" strokeWidth={1.45} />
      </div>
      <CardContent className="px-3 pt-4 pb-5">
        <h3 className="text-control font-heading">{label}</h3>
        <div className="mt-2 flex min-h-8 flex-wrap items-baseline justify-center gap-x-2 text-2xl font-emphasis font-heading tabular-nums">
          {value}
        </div>
        <p className="mt-1 text-caption text-muted-foreground">{detail}</p>
      </CardContent>
    </Card>
  )
}
