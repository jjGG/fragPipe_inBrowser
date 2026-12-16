import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Search } from 'lucide-react';
import type { EnumOption, ParameterSchema } from '../types';

export const SectionCard: React.FC<{
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  rightSlot?: React.ReactNode;
  disabled?: boolean;
  children: React.ReactNode;
}> = ({ title, subtitle, badge, rightSlot, disabled, children }) => (
  <section
    className={`rounded-lg border border-slate-200 bg-white shadow-xs transition-opacity ${
      disabled ? 'opacity-55' : ''
    }`}
  >
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
      <div className="flex items-center gap-2.5">
        <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
        {badge}
      </div>
      {rightSlot}
    </div>
    {subtitle && (
      <p className="border-b border-slate-100 bg-slate-50/30 px-4 py-1.5 text-xs text-slate-500">
        {subtitle}
      </p>
    )}
    <div className={`p-4 ${disabled ? 'pointer-events-none select-none' : ''}`}>{children}</div>
  </section>
);

export const BoolCheck: React.FC<{
  label: string;
  propKey?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  hint?: string;
  strong?: boolean;
}> = ({ label, propKey, checked, onChange, hint, strong }) => (
  <label className="inline-flex cursor-pointer items-start gap-2 text-xs text-slate-700">
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
    />
    <span>
      <span className={strong ? 'font-semibold text-slate-900 text-sm' : 'font-medium text-slate-800'}>
        {label}
      </span>
      {propKey && <code className="ml-1.5 text-[10px] text-slate-400">({propKey})</code>}
      {hint && <span className="block text-[11px] text-slate-500">{hint}</span>}
    </span>
  </label>
);

export const FieldInput: React.FC<{
  label: string;
  propKey?: string;
  value: string;
  onChange: (val: string) => void;
  type?: 'text' | 'number';
  step?: string;
  placeholder?: string;
  suffix?: string;
}> = ({ label, propKey, value, onChange, type = 'text', step, placeholder, suffix }) => (
  <div className="flex flex-col gap-1">
    <label className="flex items-center justify-between text-xs font-medium text-slate-700">
      <span>{label}</span>
      {propKey && <code className="text-[10px] font-normal text-slate-400">{propKey}</code>}
    </label>
    <div className="flex items-center gap-1.5">
      <input
        type={type}
        step={step}
        value={value ?? ''}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
      />
      {suffix && <span className="shrink-0 text-xs text-slate-500">{suffix}</span>}
    </div>
  </div>
);

export const FieldSelect: React.FC<{
  label: string;
  propKey?: string;
  value: string;
  options: EnumOption[];
  onChange: (val: string) => void;
}> = ({ label, propKey, value, options, onChange }) => {
  const hasCurrent = options.some((o) => o.value === value);
  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-center justify-between text-xs font-medium text-slate-700">
        <span>{label}</span>
        {propKey && <code className="text-[10px] font-normal text-slate-400">{propKey}</code>}
      </label>
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
      >
        {!hasCurrent && value !== undefined && (
          <option value={value}>{value || '(empty)'}</option>
        )}
        {options.map((o) => (
          <option key={`${o.value}-${o.label}`} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
};

export const RawNamespaceParamsAccordion: React.FC<{
  tabId: string;
  title?: string;
  defaultOpen?: boolean;
  schemaParams: ParameterSchema[];
  params: Record<string, string>;
  basePresetParams: Record<string, string>;
  onParamChange: (key: string, value: string) => void;
  excludeKeys?: Set<string>;
}> = ({
  tabId,
  title = 'All Underlying .workflow Parameters for This Tab',
  defaultOpen = false,
  schemaParams,
  params,
  basePresetParams,
  onParamChange,
  excludeKeys,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const [query, setQuery] = useState('');

  const tabItems = useMemo(() => {
    return schemaParams.filter((p) => {
      if (p.tab_id !== tabId) return false;
      if (p.value_type === 'mods_table') return false;
      if (excludeKeys?.has(p.key)) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return p.key.toLowerCase().includes(q) || p.label.toLowerCase().includes(q);
    });
  }, [schemaParams, tabId, excludeKeys, query]);

  const modifiedCount = useMemo(
    () =>
      tabItems.filter(
        (p) => (params[p.key] ?? '') !== (basePresetParams[p.key] ?? p.default_value ?? '')
      ).length,
    [tabItems, params, basePresetParams]
  );

  if (schemaParams.filter((p) => p.tab_id === tabId && p.value_type !== 'mods_table').length === 0) {
    return null;
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white shadow-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
      >
        <div className="flex items-center gap-2">
          {open ? <ChevronDown className="h-4 w-4 text-slate-500" /> : <ChevronRight className="h-4 w-4 text-slate-500" />}
          <span>{title}</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-normal text-slate-600">
            {tabItems.length} keys
          </span>
          {modifiedCount > 0 && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
              {modifiedCount} customized
            </span>
          )}
        </div>
        <span className="text-[11px] font-normal text-slate-400">
          Direct 1:1 `.workflow` key inspector
        </span>
      </button>

      {open && (
        <div className="border-t border-slate-100 p-4">
          <div className="mb-3 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter parameter key or label..."
                className="w-full rounded-md border border-slate-300 py-1.5 pr-3 pl-8 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {tabItems.map((item) => {
              const cur = params[item.key] ?? item.default_value ?? '';
              const baseVal = basePresetParams[item.key] ?? item.default_value ?? '';
              const isDirty = cur !== baseVal;

              return (
                <div
                  key={item.key}
                  className={`rounded-md border p-2.5 ${
                    isDirty ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200 bg-slate-50/40'
                  }`}
                >
                  <div className="mb-1.5 flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-medium text-slate-800">{item.label}</div>
                      <code className="text-[10px] text-slate-500">{item.key}</code>
                    </div>
                    {isDirty && (
                      <button
                        type="button"
                        title={`Reset to preset default (${baseVal})`}
                        onClick={() => onParamChange(item.key, baseVal)}
                        className="rounded p-1 text-amber-700 hover:bg-amber-100"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {item.value_type === 'boolean' ? (
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={cur === 'true'}
                        onChange={(e) => onParamChange(item.key, e.target.checked ? 'true' : 'false')}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600"
                      />
                      <span>{cur === 'true' ? 'Enabled (true)' : 'Disabled (false)'}</span>
                    </label>
                  ) : item.value_type === 'enum' && item.options.length > 0 ? (
                    <select
                      value={cur}
                      onChange={(e) => onParamChange(item.key, e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      {!item.options.some((o) => o.value === cur) && (
                        <option value={cur}>{cur || '(empty)'}</option>
                      )}
                      {item.options.map((o) => (
                        <option key={`${o.value}-${o.label}`} value={o.value}>
                          {o.label} ({o.value})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={item.value_type === 'int' || item.value_type === 'float' ? 'number' : 'text'}
                      step={item.value_type === 'float' ? 'any' : '1'}
                      value={cur}
                      onChange={(e) => onParamChange(item.key, e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
