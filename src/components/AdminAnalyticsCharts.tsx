import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from 'recharts';
import type { AdminStats, EventCategory } from '../types/index.ts';
import { CATEGORY_THEME } from '../config/categoryTheme.ts';

interface AdminAnalyticsChartsProps {
  stats: AdminStats | null;
  loading: boolean;
  onSelectEvent?: (eventId: number) => void;
}

type TrendRange = '6m' | '12m';
type PopularityView = 'events' | 'categories';

function truncateLabel(text: string, maxLength = 22): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

interface MonthlyTooltipPayloadItem {
  dataKey?: string;
  name?: string;
  value?: number;
  color?: string;
  payload?: {
    label: string;
    registrations: number;
    signups: number;
  };
}

function MonthlyTrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: MonthlyTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs">
      <p className="font-semibold text-slate-900 mb-1.5">{row.label}</p>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-5">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-blue-700 inline-block" aria-hidden="true" />
            Event Registrations
          </span>
          <span className="font-mono font-semibold tabular-nums text-slate-900">
            {row.registrations}
          </span>
        </div>
        <div className="flex items-center justify-between gap-5">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-xs bg-teal-600 inline-block" aria-hidden="true" />
            Student Sign-Ups
          </span>
          <span className="font-mono font-semibold tabular-nums text-slate-900">
            {row.signups}
          </span>
        </div>
      </div>
    </div>
  );
}

interface PopularityTooltipPayloadItem {
  payload?: {
    title: string;
    category: EventCategory;
    registrations: number;
    capacity: number;
    fill_rate: number;
  };
}

function EventPopularityTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: PopularityTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs max-w-[260px]">
      <p className="font-semibold text-slate-900 leading-snug">{item.title}</p>
      <p className="text-slate-500 mt-0.5">{item.category}</p>
      <div className="mt-2 pt-2 border-t border-slate-100 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Registrations</span>
          <span className="font-mono font-semibold tabular-nums text-blue-700">
            {item.registrations} / {item.capacity}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">Seat Fill Rate</span>
          <span className="font-mono font-semibold tabular-nums text-slate-900">
            {item.fill_rate}%
          </span>
        </div>
      </div>
    </div>
  );
}

interface CategoryTooltipPayloadItem {
  payload?: {
    category: EventCategory;
    event_count: number;
    registration_count: number;
    share: number;
  };
}

function CategoryTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: CategoryTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs">
      <p className="font-semibold text-slate-900">{item.category}</p>
      <div className="mt-1.5 space-y-1">
        <div className="flex items-center justify-between gap-5">
          <span className="text-slate-600">Registrations</span>
          <span className="font-mono font-semibold tabular-nums text-blue-700">
            {item.registration_count}
          </span>
        </div>
        <div className="flex items-center justify-between gap-5">
          <span className="text-slate-600">Share of Total</span>
          <span className="font-mono font-semibold tabular-nums text-slate-900">
            {item.share}%
          </span>
        </div>
        <div className="flex items-center justify-between gap-5">
          <span className="text-slate-600">Events Hosted</span>
          <span className="font-mono font-semibold tabular-nums text-slate-900">
            {item.event_count}
          </span>
        </div>
      </div>
    </div>
  );
}

export function AdminAnalyticsCharts({
  stats,
  loading,
  onSelectEvent,
}: AdminAnalyticsChartsProps) {
  const [trendRange, setTrendRange] = useState<TrendRange>('6m');
  const [popularityView, setPopularityView] = useState<PopularityView>('events');

  const monthlyData = useMemo(() => {
    const all = stats?.monthlyBreakdown ?? [];
    return trendRange === '6m' ? all.slice(-6) : all;
  }, [stats, trendRange]);

  const trendSummary = useMemo(() => {
    const totalRegs = monthlyData.reduce((sum, item) => sum + item.registrations, 0);
    const totalSignups = monthlyData.reduce((sum, item) => sum + item.signups, 0);
    const peak = monthlyData.reduce(
      (best, item) => (item.registrations > best.registrations ? item : best),
      { label: '—', registrations: 0, signups: 0, month: '', shortLabel: '' }
    );
    return { totalRegs, totalSignups, peakLabel: peak.registrations > 0 ? peak.label : '—' };
  }, [monthlyData]);

  const topEventsData = useMemo(() => {
    const items = stats?.eventPopularity ?? [];
    return items.slice(0, 6).map((item) => ({
      ...item,
      shortTitle: truncateLabel(item.title, 24),
    }));
  }, [stats]);

  const categoryData = useMemo(() => {
    const items = stats?.categoryBreakdown ?? [];
    const total = items.reduce((sum, c) => sum + c.registration_count, 0);
    return [...items]
      .sort((a, b) => b.registration_count - a.registration_count)
      .map((item) => ({
        ...item,
        share: total > 0 ? Math.round((item.registration_count / total) * 100) : 0,
      }));
  }, [stats]);

  return (
    <section
      aria-label="Registration trends and event popularity analytics"
      className="grid grid-cols-1 lg:grid-cols-12 gap-6"
    >
      {/* Left Card: Monthly Sign-Ups & Registration Trends */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-5 border-b border-slate-100">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
              Monthly Registration &amp; Sign-Up Trends
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span className="font-mono tabular-nums">
                {trendSummary.totalRegs} registrations
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {trendSummary.totalSignups} new sign-ups
              </span>
              <span aria-hidden="true">·</span>
              <span>Peak: {trendSummary.peakLabel}</span>
            </div>
          </div>

          <div
            role="group"
            aria-label="Chart time range"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0"
          >
            <button
              type="button"
              onClick={() => setTrendRange('6m')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                trendRange === '6m'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              6 Months
            </button>
            <button
              type="button"
              onClick={() => setTrendRange('12m')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                trendRange === '12m'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              12 Months
            </button>
          </div>
        </div>

        {/* Clean inline legend */}
        <div className="mt-4 flex flex-wrap items-center gap-5 text-xs text-slate-600">
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-xs bg-blue-700 inline-block" aria-hidden="true" />
            Event Registrations
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-xs bg-teal-600 inline-block" aria-hidden="true" />
            New Student Sign-Ups
          </span>
        </div>

        <div className="mt-4 h-[270px] w-full">
          {loading ? (
            <div className="h-full w-full flex items-end gap-3 pt-8 px-2 animate-pulse">
              {[42, 60, 52, 74, 68, 88].map((pct, i) => (
                <div
                  key={i}
                  className="flex-1 bg-slate-100 rounded-t-md"
                  style={{ height: `${pct}%` }}
                />
              ))}
            </div>
          ) : monthlyData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">
              No monthly activity recorded yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={monthlyData}
                margin={{ top: 8, right: 10, left: -18, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="regAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1D4ED8" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#1D4ED8" stopOpacity={0.01} />
                  </linearGradient>
                  <linearGradient id="signupAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0D9488" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#0D9488" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="shortLabel"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#64748B', fontSize: 12, fontFamily: 'JetBrains Mono, monospace' }}
                  dy={8}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#64748B', fontSize: 12, fontFamily: 'JetBrains Mono, monospace' }}
                />
                <Tooltip content={<MonthlyTrendTooltip />} />
                <Area
                  type="monotone"
                  dataKey="registrations"
                  name="Event Registrations"
                  stroke="#1D4ED8"
                  strokeWidth={2.25}
                  fill="url(#regAreaFill)"
                  activeDot={{ r: 5, fill: '#1D4ED8', stroke: '#FFFFFF', strokeWidth: 2 }}
                />
                <Area
                  type="monotone"
                  dataKey="signups"
                  name="New Student Sign-Ups"
                  stroke="#0D9488"
                  strokeWidth={2}
                  fill="url(#signupAreaFill)"
                  activeDot={{ r: 4, fill: '#0D9488', stroke: '#FFFFFF', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Right Card: Event Popularity & Category Breakdown */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-5 border-b border-slate-100">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
              Event Popularity
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {popularityView === 'events'
                ? 'Top campus events by total registrations · Click a bar to inspect roster'
                : 'Total student registrations distributed across event categories'}
            </p>
          </div>

          <div
            role="group"
            aria-label="Popularity breakdown view"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0"
          >
            <button
              type="button"
              onClick={() => setPopularityView('events')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                popularityView === 'events'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Top Events
            </button>
            <button
              type="button"
              onClick={() => setPopularityView('categories')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                popularityView === 'categories'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Categories
            </button>
          </div>
        </div>

        <div className="mt-5 h-[285px] w-full flex-1">
          {loading ? (
            <div className="h-full flex flex-col justify-center gap-4 animate-pulse">
              {[86, 72, 60, 48, 38].map((w, i) => (
                <div key={i} className="h-6 bg-slate-100 rounded-md" style={{ width: `${w}%` }} />
              ))}
            </div>
          ) : popularityView === 'events' ? (
            topEventsData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                Publish events to compare registration popularity.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topEventsData}
                  layout="vertical"
                  margin={{ top: 4, right: 18, left: 6, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#64748B', fontSize: 12, fontFamily: 'JetBrains Mono, monospace' }}
                  />
                  <YAxis
                    type="category"
                    dataKey="shortTitle"
                    width={142}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#334155', fontSize: 11.5 }}
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
                    content={<EventPopularityTooltip />}
                  />
                  <Bar
                    dataKey="registrations"
                    radius={[0, 5, 5, 0]}
                    barSize={20}
                    className={onSelectEvent ? 'cursor-pointer' : undefined}
                    onClick={(barData) => {
                      const eventId = Number(barData?.payload?.event_id);
                      if (onSelectEvent && Number.isInteger(eventId) && eventId > 0) {
                        onSelectEvent(eventId);
                      }
                    }}
                  >
                    {topEventsData.map((entry, idx) => (
                      <Cell
                        key={entry.event_id}
                        fill={idx === 0 ? '#1D4ED8' : idx === 1 ? '#2563EB' : '#60A5FA'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )
          ) : categoryData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">
              No category registrations recorded yet.
            </div>
          ) : (
            <div className="h-full flex flex-col">
              <div className="flex-1 min-h-[210px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={categoryData}
                    margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                    <XAxis
                      dataKey="category"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#334155', fontSize: 12 }}
                      dy={6}
                    />
                    <YAxis
                      allowDecimals={false}
                      axisLine={false}
                      tickLine={false}
                      tick={{
                        fill: '#64748B',
                        fontSize: 12,
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                    <Tooltip cursor={{ fill: '#F1F5F9' }} content={<CategoryTooltip />} />
                    <Bar dataKey="registration_count" radius={[5, 5, 0, 0]} barSize={38}>
                      {categoryData.map((entry) => (
                        <Cell
                          key={entry.category}
                          fill={CATEGORY_THEME[entry.category]?.color ?? '#2563EB'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Category share strip */}
              <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                {categoryData.map((cat) => (
                  <div key={cat.category}>
                    <div className="flex items-center gap-1.5 text-slate-600">
                      <span
                        className="w-2 h-2 rounded-xs shrink-0"
                        style={{ backgroundColor: CATEGORY_THEME[cat.category]?.color ?? '#2563EB' }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{cat.category}</span>
                    </div>
                    <p className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900">
                      {cat.share}%{' '}
                      <span className="font-normal text-slate-500">({cat.registration_count})</span>
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
