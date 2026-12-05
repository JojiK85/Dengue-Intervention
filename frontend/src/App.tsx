import { useEffect, useState } from 'react'
import {
  Activity,
  BrainCircuit,
  CalendarClock,
  Map as MapIcon,
  Moon,
  Network,
  RefreshCw,
  Route,
  ShieldCheck,
  Sun,
} from 'lucide-react'
import { dengueApi } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DashboardContainer, DashboardNav, type DashboardNavItem } from '@/components/ui/dashboard-layout'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import type { CityTopology, DailySimulationState } from '@/types/dengue'
import { OverviewView } from '@/views/OverviewView'
import { NetworkVisualizerView } from '@/views/NetworkVisualizerView'
import { PlanningCpmView } from '@/views/PlanningCpmView'
import { ScenariosView } from '@/views/ScenariosView'
import { SearchCspView } from '@/views/SearchCspView'
import { UncertaintyView } from '@/views/UncertaintyView'

type NavTab = 'overview' | 'search-csp' | 'planning' | 'uncertainty' | 'scenarios' | 'network'

const NAV_ITEMS: DashboardNavItem<NavTab>[] = [
  { id: 'overview', label: 'City Command', subtitle: 'Monitor simulated dengue cases, ward risk, and intervention capacity.', icon: MapIcon },
  { id: 'search-csp', label: 'Search & CSP', subtitle: 'Compare hospital routes and review resource allocation across wards.', icon: Route },
  { id: 'planning', label: 'Planning & CPM', subtitle: 'Review the intervention schedule and test replanning after a disruption.', icon: CalendarClock },
  { id: 'uncertainty', label: 'Bayes Net Lab', subtitle: 'Explore how surveillance evidence affects estimated ward risk.', icon: BrainCircuit },
  { id: 'scenarios', label: 'Stress Scenarios', subtitle: 'Compare simulation outcomes across eight benchmark scenarios.', icon: ShieldCheck },
  { id: 'network', label: 'Network Visualizer', subtitle: 'Follow a search as it evaluates roads and selects a route.', icon: Network },
]

export function App() {
  // Default to Clinical Light EOC; user can toggle Dark Ops Mode via header switch
  const [darkMode, setDarkMode] = useState<boolean>(false)
  const [activeTab, setActiveTab] = useState<NavTab>('overview')
  const [topology, setTopology] = useState<CityTopology | null>(null)
  const [timeline, setTimeline] = useState<DailySimulationState[]>([])
  const [selectedDay, setSelectedDay] = useState<number>(14)
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
  }, [darkMode])

  const loadInitialData = async (refresh = false) => {
    setLoading(true)
    setError(null)
    try {
      const [topo, tl] = await Promise.all([
        dengueApi.getTopology(),
        dengueApi.getTimeline(refresh),
      ])
      setTopology(topo)
      setTimeline(tl.days)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect to FastAPI backend')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadInitialData(false)
  }, [])

  const activePage = NAV_ITEMS.find(({ id }) => id === activeTab) ?? NAV_ITEMS[0]

  return (
    <>
      <a href="#dashboard-main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded-field focus:bg-card focus:p-3">
        Skip to dashboard
      </a>
      <header className="border-b border-border bg-card">
        <DashboardContainer className="flex flex-wrap items-center justify-between gap-4 py-4 sm:py-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-control bg-secondary">
              <Activity aria-hidden="true" className="size-6 text-accent-foreground" />
            </span>
            <div>
              <p className="text-control font-heading sm:text-base">BMC Dengue Operations</p>
              <p className="text-caption text-muted-foreground">Emergency Operations Center</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex min-h-11 items-center gap-2 rounded-full border border-border bg-muted px-3">
              <Sun aria-hidden="true" className="size-4 text-muted-foreground" />
              <Switch aria-label="Dark mode" checked={darkMode} onCheckedChange={setDarkMode} />
              <Moon aria-hidden="true" className="size-4 text-muted-foreground" />
            </div>
            <Button size="lg" onClick={() => void loadInitialData(true)} disabled={loading}>
              <RefreshCw aria-hidden="true" className={cn('size-4', loading && 'motion-safe:animate-spin')} />
              Refresh twin
            </Button>
          </div>
        </DashboardContainer>
        <DashboardContainer className="pb-3">
          <DashboardNav items={NAV_ITEMS} active={activeTab} onSelect={setActiveTab} />
        </DashboardContainer>
      </header>

      <DashboardContainer className="py-5 sm:py-section">
        <main id="dashboard-main" tabIndex={-1} className="min-w-0">
          <div className="mb-gutter">
            <h1 className="text-page-title font-emphasis font-heading tracking-tight">{activePage.label}</h1>
            <p className="mt-2 text-control text-muted-foreground">{activePage.subtitle}</p>
          </div>
          {activeTab === 'network' ? (
            <NetworkVisualizerView />
          ) : error ? (
            <Card role="alert" className="p-gutter">
              <div className="font-semibold">Backend Connection Error</div>
              <p className="mt-1 text-xs">{error}</p>
              <p className="mt-2 text-xs wrap-anywhere">
                Ensure FastAPI is running: .\.venv\Scripts\python.exe -m uvicorn api.server:app --port 8000
              </p>
              <Button className="mt-4" size="sm" onClick={() => void loadInitialData(false)}>
                Retry Connection
              </Button>
            </Card>
          ) : loading || !topology ? (
            <Card role="status">
              <CardContent className="grid min-h-52 place-items-center p-gutter text-center text-control text-muted-foreground">
                Initializing the municipal digital twin and 30-day simulation…
              </CardContent>
            </Card>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  topology={topology}
                  timeline={timeline}
                  selectedDay={selectedDay}
                  onSelectDay={setSelectedDay}
                  onNavigateTab={(tab) => setActiveTab(tab as NavTab)}
                />
              )}
              {activeTab === 'search-csp' && <SearchCspView topology={topology} />}
              {activeTab === 'planning' && <PlanningCpmView topology={topology} />}
              {activeTab === 'uncertainty' && <UncertaintyView topology={topology} />}
              {activeTab === 'scenarios' && <ScenariosView />}
            </>
          )}
        </main>
      </DashboardContainer>
    </>
  )
}

export default App
