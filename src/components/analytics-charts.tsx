"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChannelPoint, DailyPoint, HeatmapCell, RetentionPoint } from "@/lib/analytics";

export function ActivityChart({ data }: { data: DailyPoint[] }) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
          <defs>
            <linearGradient id="messages" x1="0" x2="0" y1="0" y2="1">
              <stop offset="5%" stopColor="#2dd4bf" stopOpacity={0.45} />
              <stop offset="95%" stopColor="#2dd4bf" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#22313a" strokeDasharray="3 3" />
          <XAxis dataKey="date" tick={{ fill: "#8fa3ad", fontSize: 11 }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fill: "#8fa3ad", fontSize: 11 }} tickLine={false} axisLine={false} width={42} />
          <Tooltip
            contentStyle={{ background: "#081114", border: "1px solid #26383e", borderRadius: 8 }}
            labelStyle={{ color: "#e6f4f1" }}
          />
          <Area
            type="monotone"
            dataKey="messages"
            name="Messages"
            stroke="#2dd4bf"
            strokeWidth={2}
            fill="url(#messages)"
          />
          <Area
            type="monotone"
            dataKey="activeMembers"
            name="Active members"
            stroke="#fbbf24"
            strokeWidth={2}
            fill="transparent"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ChannelChart({ data }: { data: ChannelPoint[] }) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 12, right: 8, top: 8, bottom: 0 }}>
          <CartesianGrid stroke="#22313a" strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" tick={{ fill: "#8fa3ad", fontSize: 11 }} tickLine={false} axisLine={false} />
          <YAxis
            type="category"
            dataKey="name"
            tick={{ fill: "#c8d7d3", fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            width={92}
          />
          <Tooltip
            contentStyle={{ background: "#081114", border: "1px solid #26383e", borderRadius: 8 }}
            labelStyle={{ color: "#e6f4f1" }}
          />
          <Bar dataKey="messages" name="Messages" fill="#38bdf8" radius={[0, 4, 4, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RetentionChart({ data }: { data: RetentionPoint[] }) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
          <CartesianGrid stroke="#22313a" strokeDasharray="3 3" />
          <XAxis dataKey="label" tick={{ fill: "#8fa3ad", fontSize: 11 }} tickLine={false} axisLine={false} />
          <YAxis tick={{ fill: "#8fa3ad", fontSize: 11 }} tickLine={false} axisLine={false} width={42} />
          <Tooltip
            contentStyle={{ background: "#081114", border: "1px solid #26383e", borderRadius: 8 }}
            labelStyle={{ color: "#e6f4f1" }}
          />
          <Bar dataKey="activated" name="Activated %" fill="#2dd4bf" radius={[4, 4, 0, 0]} />
          <Bar dataKey="day7" name="D7 retention %" fill="#f43f5e" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ActivityHeatmap({ data }: { data: HeatmapCell[] }) {
  const max = Math.max(...data.map((cell) => cell.messages), 1);
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  return (
    <div className="w-full overflow-x-auto">
      <div className="min-w-[680px]">
        <div className="grid grid-cols-[44px_repeat(24,minmax(20px,1fr))] gap-1 text-[10px] text-[#8fa3ad]">
          <div />
          {Array.from({ length: 24 }, (_, hour) => (
            <div className="text-center" key={hour}>
              {hour % 3 === 0 ? hour : ""}
            </div>
          ))}
          {days.map((day, dayIndex) => (
            <Row data={data} day={day} dayIndex={dayIndex} key={day} max={max} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Row({
  data,
  day,
  dayIndex,
  max,
}: {
  data: HeatmapCell[];
  day: string;
  dayIndex: number;
  max: number;
}) {
  const cells = data.filter((cell) => cell.dayIndex === dayIndex);

  return (
    <>
      <div className="flex h-6 items-center text-xs text-[#c8d7d3]">{day}</div>
      {cells.map((cell) => {
        const opacity = cell.messages === 0 ? 0.08 : 0.2 + (cell.messages / max) * 0.8;
        return (
          <div
            className="h-6 rounded-[3px] border border-white/5"
            key={`${cell.dayIndex}-${cell.hour}`}
            style={{ backgroundColor: `rgba(45, 212, 191, ${opacity})` }}
            title={`${cell.day} ${cell.hour}:00 · ${cell.messages} messages · ${cell.activeMembers} members`}
          />
        );
      })}
    </>
  );
}
