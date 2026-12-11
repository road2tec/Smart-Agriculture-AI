import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartColumn } from 'lucide-react';
import { Empty } from './ui.jsx';

const axis = { tick: { fill: 'var(--chart-text)', fontSize: 11 }, tickLine: false, axisLine: false };
const tooltip = {
  contentStyle: { background: 'var(--chart-surface)', border: '1px solid var(--chart-grid)', borderRadius: 12, fontSize: 12 },
  labelStyle: { color: 'var(--chart-text)' },
};
const none = <Empty icon={ChartColumn}>No records in this period.</Empty>;

export function TrendChart({ data, dataKey, name, unit, color, formatTime, height = 220 }) {
  const points = data.filter((d) => d[dataKey] !== null && d[dataKey] !== undefined).length;
  if (!points) return none;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ left: -12, right: 8, top: 4 }}>
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis dataKey="time" {...axis} tickFormatter={formatTime} minTickGap={32} />
        <YAxis {...axis} domain={['auto', 'auto']} width={48} />
        <Tooltip {...tooltip} labelFormatter={formatTime} formatter={(v) => [`${Number(v).toFixed(2)} ${unit}`, name]} />
        <Area type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} fill={color} fillOpacity={0.12} dot={points < 3} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function CountBars({ data, x, bars, layout = 'horizontal', height = 240, unit = '' }) {
  if (!data.length) return none;
  const vertical = layout === 'vertical';
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={layout} margin={{ left: vertical ? 8 : -12, right: 8, top: 4 }}>
        <CartesianGrid stroke="var(--chart-grid)" vertical={vertical} horizontal={!vertical} />
        {vertical ? <XAxis type="number" {...axis} allowDecimals={false} /> : <XAxis dataKey={x} {...axis} minTickGap={16} />}
        {vertical ? <YAxis type="category" dataKey={x} {...axis} width={130} /> : <YAxis {...axis} width={48} />}
        <Tooltip {...tooltip} cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }} formatter={(v, n) => [`${v}${unit}`, n]} />
        {bars.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
        {bars.map((bar, index) => (
          <Bar
            key={bar.key} dataKey={bar.key} name={bar.name} fill={bar.color} stackId="stack" maxBarSize={36}
            stroke="var(--chart-surface)" strokeWidth={bars.length > 1 ? 2 : 0}
            radius={index === bars.length - 1 ? (vertical ? [0, 4, 4, 0] : [4, 4, 0, 0]) : 0} isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function HealthDonut({ healthy, affected, height = 240 }) {
  if (!healthy && !affected) return none;
  const data = [{ name: 'Healthy', value: healthy, color: 'var(--series-blue)' }, { name: 'Unhealthy', value: affected, color: 'var(--series-orange)' }];
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius="50%" outerRadius="72%" stroke="var(--chart-surface)" strokeWidth={2} label={({ value }) => value || ''} isAnimationActive={false}>
          {data.map((d) => <Cell key={d.name} fill={d.color} />)}
        </Pie>
        <Tooltip {...tooltip} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}
