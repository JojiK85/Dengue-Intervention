import type { ReactNode } from 'react'
import './ResultTable.css'

export function ResultTable({ label, columns, rows }: {
  label: string
  columns: string[]
  rows: Array<{ id: string; cells: ReactNode[] }>
}) {
  if (!rows.length) return <p className="text-control text-muted-foreground">No {label.toLowerCase()} for this run.</p>

  return (
    <div className={`result-table rounded-control border border-border${columns.length > 3 ? ' result-table-wide' : ''}`}>
      <table role="table" aria-label={label} className="w-full text-left text-caption tabular-nums">
        <thead role="rowgroup" className="border-b border-border bg-muted text-muted-foreground">
          <tr role="row">{columns.map((name) => <th role="columnheader" key={name} scope="col" className="px-2 py-2.5 font-heading sm:px-3">{name}</th>)}</tr>
        </thead>
        <tbody role="rowgroup" className="divide-y divide-border">
          {rows.map(({ id, cells }) => (
            <tr role="row" key={id}>
              <th role="rowheader" scope="row" className="px-2 py-2.5 font-heading sm:px-3">{cells[0]}</th>
              {cells.slice(1).map((cell, index) => (
                <td role="cell" key={columns[index + 1]} className="px-2 py-2.5 sm:px-3">
                  <span aria-hidden="true" className="result-table-label">{columns[index + 1]}</span>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Readings({ values }: { values: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-2 gap-3 min-[360px]:grid-cols-3">
      {values.map(([label, value]) => (
        <div key={label} className="min-w-0 rounded-control border border-border bg-muted/30 p-3">
          <dt className="break-words text-caption text-muted-foreground">{label}</dt>
          <dd className="mt-1 break-words text-control font-emphasis font-heading tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
