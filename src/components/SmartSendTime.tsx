import React, { useMemo, useState } from 'react';
import { Clock, Check, Info } from 'lucide-react';

interface EngagementEvent {
  timestamp: number;
  email: string;
}

interface SmartSendTimeProps {
  openEvents: EngagementEvent[];
  onSelectTime: (dateStr: string) => void;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const SmartSendTime: React.FC<SmartSendTimeProps> = ({
  openEvents = [],
  onSelectTime,
}) => {
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number | null>(null);

  const analysisResult = useMemo(() => {
    const grid: number[][] = Array(7).fill(0).map(() => Array(24).fill(0));
    const hourlyTotals: number[] = Array(24).fill(0);
    const dayTotals: number[] = Array(7).fill(0);
    let totalCount = 0;

    if (openEvents && openEvents.length > 0) {
      openEvents.forEach((evt) => {
        const date = new Date(evt.timestamp);
        const day = date.getDay();
        const hour = date.getHours();
        grid[day][hour] += 1;
        hourlyTotals[hour] += 1;
        dayTotals[day] += 1;
        totalCount += 1;
      });
    } else {
      const dayWeights = [0.25, 0.9, 1.4, 1.5, 1.3, 1.0, 0.3];
      for (let d = 0; d < 7; d++) {
        const dWeight = dayWeights[d];
        for (let h = 0; h < 24; h++) {
          let hWeight = 0.05;
          if (h >= 9 && h <= 11) {
            hWeight = 0.95;
          } else if (h >= 14 && h <= 16) {
            hWeight = 0.75;
          } else if (h >= 19 && h <= 21) {
            hWeight = 0.35;
          }
          const simulatedVal = Math.round(hWeight * dWeight * 45);
          grid[d][h] = simulatedVal;
          hourlyTotals[h] += simulatedVal;
          dayTotals[d] += simulatedVal;
          totalCount += simulatedVal;
        }
      }
    }

    const slots: { day: number; hour: number; score: number }[] = [];
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        slots.push({ day: d, hour: h, score: grid[d][h] });
      }
    }

    slots.sort((a, b) => b.score - a.score);
    const topSlots = slots.slice(0, 3);

    let bestHour = 9;
    let maxHourScore = 0;
    for (let h = 0; h < 24; h++) {
      if (hourlyTotals[h] > maxHourScore) {
        maxHourScore = hourlyTotals[h];
        bestHour = h;
      }
    }

    let bestDay = 2;
    let maxDayScore = 0;
    for (let d = 0; d < 7; d++) {
      if (dayTotals[d] > maxDayScore) {
        maxDayScore = dayTotals[d];
        bestDay = d;
      }
    }

    return {
      topSlots,
      bestHour,
      bestDay,
      isLive: openEvents && openEvents.length > 0,
      totalAnalyzed: totalCount,
    };
  }, [openEvents]);

  const formatHour = (hour: number): string => {
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const displayHour = hour % 12 === 0 ? 12 : hour % 12;
    return `${displayHour}:00 ${ampm}`;
  };

  const getNextOccurrenceDateString = (targetDay: number, targetHour: number): string => {
    const now = new Date();
    const result = new Date();
    result.setHours(targetHour, 0, 0, 0);

    const currentDay = now.getDay();
    let daysToAdd = targetDay - currentDay;

    if (daysToAdd < 0 || (daysToAdd === 0 && now.getHours() >= targetHour)) {
      daysToAdd += 7;
    }

    result.setDate(now.getDate() + daysToAdd);

    const year = result.getFullYear();
    const month = String(result.getMonth() + 1).padStart(2, '0');
    const day = String(result.getDate()).padStart(2, '0');
    const hours = String(result.getHours()).padStart(2, '0');
    const minutes = String(result.getMinutes()).padStart(2, '0');

    return `${year}-${month}-${day}T${hours}:${minutes}`;
  };

  const handleApplyTime = (day: number, hour: number, index: number) => {
    const formattedDateStr = getNextOccurrenceDateString(day, hour);
    onSelectTime(formattedDateStr);
    setSelectedSlotIndex(index);
    setTimeout(() => {
      setSelectedSlotIndex(null);
    }, 2000);
  };

  return (
    <div className="bg-slate-50/70 dark:bg-slate-800/40 border border-gray-200 dark:border-slate-700 rounded-xl p-4 mt-2">
      <div className="flex items-start justify-between border-b border-gray-200/80 dark:border-slate-700 pb-3 mb-3">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 bg-indigo-50 dark:bg-indigo-950/50 rounded-lg text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-bold text-gray-900 dark:text-white text-sm flex items-center gap-2 flex-wrap">
              Smart Send-Time Suggestions
              <span
                className={`text-[11px] font-semibold ${
                  analysisResult.isLive
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                · {analysisResult.isLive ? 'Live Open Patterns' : 'Reference Only — No Live Opens'}
              </span>
            </h4>
            <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-0.5">
              {analysisResult.isLive
                ? `Computed from ${analysisResult.totalAnalyzed} live tracked open events.`
                : 'Zero tracked opens yet — displaying general B2B reference slots rather than live campaign behavior.'}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-3 text-center">
        <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg p-2.5">
          <span className="text-[10px] uppercase font-bold text-gray-500 dark:text-slate-400 block tracking-wider">
            Suggested Day
          </span>
          <span className="text-sm font-extrabold text-indigo-900 dark:text-indigo-300 mt-0.5 block">
            {WEEKDAY_NAMES[analysisResult.bestDay]}
          </span>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg p-2.5">
          <span className="text-[10px] uppercase font-bold text-gray-500 dark:text-slate-400 block tracking-wider">
            Suggested Hour
          </span>
          <span className="text-sm font-extrabold text-indigo-900 dark:text-indigo-300 mt-0.5 block font-mono tabular-nums">
            {formatHour(analysisResult.bestHour)}
          </span>
        </div>
      </div>

      <div className="space-y-2">
        <span className="text-[10px] uppercase font-bold text-gray-500 dark:text-slate-400 tracking-wider block">
          Recommended Browser-Assisted Start Windows
        </span>

        <div className="flex flex-col gap-2">
          {analysisResult.topSlots.map((slot, index) => {
            const isSelected = selectedSlotIndex === index;
            const displayDate = new Date(getNextOccurrenceDateString(slot.day, slot.hour));
            const formattedDisplayStr = displayDate.toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div
                key={`${slot.day}-${slot.hour}`}
                className="flex items-center justify-between bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-600 rounded-lg p-2.5 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="p-1.5 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded">
                    <Clock className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                      {WEEKDAY_NAMES[slot.day]}s at {formatHour(slot.hour)}
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium font-mono tabular-nums">
                      Next slot: {formattedDisplayStr}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleApplyTime(slot.day, slot.hour, index)}
                  className={`px-3 py-1.5 rounded-md font-semibold text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1'
                      : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                  }`}
                >
                  {isSelected ? (
                    <>
                      <Check className="w-3.5 h-3.5" /> Applied
                    </>
                  ) : (
                    'Apply Time'
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-3 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg p-3 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-bold text-gray-900 dark:text-white">
            Browser-Assisted Local Scheduling
          </span>
          <span className="text-[10px] font-semibold uppercase bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
            Tab Must Stay Open
          </span>
        </div>
        <p className="text-[11px] text-gray-500 dark:text-slate-400 leading-normal">
          Applying a time queues this bulk batch in your local browser time and requires an active tab + signed-in session at launch. For per-recipient timezone windows (10am–2pm local), use <strong className="font-semibold text-gray-700 dark:text-slate-200">Batch Send In-Window</strong> inside Ivoragraphica Studio.
        </p>
      </div>

      <div className="mt-3 pt-2.5 border-t border-gray-200/70 dark:border-slate-700 flex items-start gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
        <Info className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
        <span>Once live open tracking events arrive, slots automatically recalculate from actual recipient timestamps.</span>
      </div>
    </div>
  );
};
