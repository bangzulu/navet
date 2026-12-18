// SL-linjebricka för shadcn/ui-projekt (från navet/ui). Kräver SL-temat (sl-tema), som definierar linjefärgerna.
import * as React from "react"
import { cn } from "@/lib/utils"

type Trafikslag = "metro" | "train" | "tram" | "ferry" | "bus" | "other"

const BOKSTAV: Record<Trafikslag, string> = { metro: "T", train: "J", tram: "L", ferry: "≈", bus: "B", other: "?" }
const NAMN: Record<Trafikslag, string> = { metro: "Tunnelbana", train: "Pendeltåg", tram: "Spårväg", ferry: "Båt", bus: "Buss", other: "Linje" }
const FRAN_MODE: Record<string, Trafikslag> = {
  SUBWAY: "metro", METRO: "metro", RAIL: "train", TRAIN: "train", MONORAIL: "train", TRAM: "tram",
  FERRY: "ferry", SHIP: "ferry", BUS: "bus", COACH: "bus", TROLLEYBUS: "bus",
}
const LOKALBANA: Record<number, string> = {
  12: "--nockebybanan", 21: "--lidingobanan", 25: "--saltsjobanan", 26: "--saltsjobanan",
  27: "--roslagsbanan", 28: "--roslagsbanan", 29: "--roslagsbanan",
}

export function linjeInfo({ id, trafikslag, mode, linje }: { id?: string; trafikslag?: Trafikslag; mode?: string; linje?: string | number }) {
  if (id?.includes(":")) { const [t, l] = id.split(":"); trafikslag = t as Trafikslag; linje = l.split("@")[0] }
  let slag: Trafikslag = trafikslag ?? FRAN_MODE[String(mode ?? "").toUpperCase()] ?? "other"
  const n = String(linje ?? ""), num = parseInt(n, 10)
  let namn = NAMN[slag], bg = "--tag", fg = "--linje-ink"
  const spar = slag === "train" || slag === "tram"
  if (slag === "metro") bg = num === 13 || num === 14 ? "--tb-rod" : num >= 17 && num <= 19 ? "--tb-gron" : "--tb-bla"
  else if (spar && LOKALBANA[num]) { slag = "tram"; namn = "Lokalbana"; bg = LOKALBANA[num] }
  else if (spar && (num === 30 || num === 31)) { slag = "tram"; namn = "Tvärbanan"; bg = "--tvarbanan"; fg = "--tvarbanan-ink" }
  else if (spar && (num === 7 || num === 22)) { slag = "tram"; namn = "Spårväg"; bg = "--sparvag-city" }
  else if (slag === "train") { const p = num >= 40 && num <= 48; namn = p ? "Pendeltåg" : "Tåg"; bg = p ? "--pendeltag" : "--tag" }
  else if (slag === "tram") bg = "--sparvag-city"
  else if (slag === "ferry") bg = "--bat"
  else if (slag === "bus") { bg = "--bus"; fg = "--bus-ink" }
  return { trafikslag: slag, namn, bokstav: BOKSTAV[slag], linje: n, bg: `var(${bg})`, fg: `var(${fg})` }
}

export interface LinjebrickaProps extends React.HTMLAttributes<HTMLSpanElement> {
  id?: string
  trafikslag?: Trafikslag
  mode?: string
  linje?: string | number
  utanSlag?: boolean
}

export function Linjebricka({ id, trafikslag, mode, linje, utanSlag, className, ...props }: LinjebrickaProps) {
  const l = linjeInfo({ id, trafikslag, mode, linje })
  return (
    <span className={cn("inline-flex items-center gap-[3px] whitespace-nowrap align-middle", className)} title={`${l.namn} ${l.linje}`} {...props}>
      {!utanSlag && (
        <span aria-hidden className="inline-grid size-[22px] place-items-center rounded-full bg-[var(--trafikslag-bg)] text-[12px] font-bold leading-none text-[var(--trafikslag-ink)]">
          {l.bokstav}
        </span>
      )}
      <span aria-hidden className="inline-block min-w-7 rounded-[3px] px-1.5 py-px text-center text-sm font-semibold leading-5" style={{ background: l.bg, color: l.fg }}>
        {l.linje}
      </span>
      <span className="sr-only">{l.namn} {l.linje}</span>
    </span>
  )
}
