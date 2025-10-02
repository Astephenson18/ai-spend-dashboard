"use client";

import React from "react";
import Papa from "papaparse";

type Department = "CoS" | "S&M" | "R&D" | "G&A" | "Unassigned";

type ColumnMapperUsage = {
  project_id: string;
  model: string;
  input_tokens: string;
  output_tokens: string;
};

type ColumnMapperCost = {
  project_id: string;
  amount_value: string;
  amount_currency: string;
  line_item: string;
};

type ColumnMapper = {
  usage: ColumnMapperUsage;
  cost: ColumnMapperCost;
};

type ProjectMeta = {
  department: Department;
  descriptor: string;
  displayName?: string;
};

type UsageRow = {
  project_id: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
};

type CostRow = {
  project_id: string;
  amount_value: number;
  amount_currency?: string;
  line_item?: string;
};

type AggregatedProject = {
  project_id: string;
  displayName: string;
  department: Department;
  descriptor: string;
  total_input_tokens: number;
  total_output_tokens: number;
  total_tokens: number;
  total_cost_usd: number;
  cost_per_million: number;
  models_used: string[];
};

const LS_META_KEY = "ai-spend-dashboard:project-meta:v1";
const LS_MAPPER_KEY = "ai-spend-dashboard:column-mapper:v1";

const DEFAULT_MAPPER: ColumnMapper = {
  usage: {
    project_id: "project_id",
    model: "model",
    input_tokens: "input_tokens",
    output_tokens: "output_tokens",
  },
  cost: {
    project_id: "project_id",
    amount_value: "amount_value",
    amount_currency: "amount_currency",
    line_item: "line_item",
  },
};

function parseNumber(raw: unknown): number {
  if (raw == null) return 0;
  if (typeof raw === "number") return isFinite(raw) ? raw : 0;
  if (typeof raw === "boolean") return raw ? 1 : 0;
  const str = String(raw)
    .replace(/[$,]/g, "")
    .trim();
  const n = Number(str);
  return Number.isFinite(n) ? n : 0;
}

function parseIntNumber(raw: unknown): number {
  const n = parseNumber(raw);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function downloadFile(filename: string, content: string, type = "text/csv;charset=utf-8;") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export default function SpendDashboard() {
  const [rawUsageRows, setRawUsageRows] = React.useState<any[]>([]);
  const [rawCostRows, setRawCostRows] = React.useState<any[]>([]);

  const [columnMapper, setColumnMapper] = React.useState<ColumnMapper>(() => {
    try {
      const saved = localStorage.getItem(LS_MAPPER_KEY);
      return saved ? (JSON.parse(saved) as ColumnMapper) : DEFAULT_MAPPER;
    } catch {
      return DEFAULT_MAPPER;
    }
  });

  const [projectMeta, setProjectMeta] = React.useState<Record<string, ProjectMeta>>(() => {
    try {
      const saved = localStorage.getItem(LS_META_KEY);
      return saved ? (JSON.parse(saved) as Record<string, ProjectMeta>) : {};
    } catch {
      return {};
    }
  });

  React.useEffect(() => {
    try {
      localStorage.setItem(LS_MAPPER_KEY, JSON.stringify(columnMapper));
    } catch {}
  }, [columnMapper]);

  React.useEffect(() => {
    try {
      localStorage.setItem(LS_META_KEY, JSON.stringify(projectMeta));
    } catch {}
  }, [projectMeta]);

  const usageRows = React.useMemo<UsageRow[]>(() => {
    const u = columnMapper.usage;
    return rawUsageRows
      .map((row) => {
        const project_id = String(row[u.project_id] ?? "").trim();
        const model = String(row[u.model] ?? "").trim();
        const input_tokens = parseIntNumber(row[u.input_tokens]);
        const output_tokens = parseIntNumber(row[u.output_tokens]);
        if (!project_id) return null;
        return { project_id, model, input_tokens, output_tokens } as UsageRow;
      })
      .filter(Boolean) as UsageRow[];
  }, [rawUsageRows, columnMapper]);

  const costRows = React.useMemo<CostRow[]>(() => {
    const c = columnMapper.cost;
    return rawCostRows
      .map((row) => {
        const project_id = String(row[c.project_id] ?? "").trim();
        const amount_value = parseNumber(row[c.amount_value]);
        const amount_currency = row[c.amount_currency]
          ? String(row[c.amount_currency])
          : undefined;
        const line_item = row[c.line_item] ? String(row[c.line_item]) : undefined;
        if (!project_id) return null;
        return { project_id, amount_value, amount_currency, line_item } as CostRow;
      })
      .filter(Boolean) as CostRow[];
  }, [rawCostRows, columnMapper]);

  const [search, setSearch] = React.useState("");
  const [departmentFilter, setDepartmentFilter] = React.useState<Department | "All">("All");

  const aggregated = React.useMemo<AggregatedProject[]>(() => {
    const byProject: Map<string, {
      total_input_tokens: number;
      total_output_tokens: number;
      models: Set<string>;
      total_cost_usd: number;
    }> = new Map();

    for (const row of usageRows) {
      const agg = byProject.get(row.project_id) ?? {
        total_input_tokens: 0,
        total_output_tokens: 0,
        models: new Set<string>(),
        total_cost_usd: 0,
      };
      agg.total_input_tokens += row.input_tokens;
      agg.total_output_tokens += row.output_tokens;
      if (row.model) agg.models.add(row.model);
      byProject.set(row.project_id, agg);
    }

    for (const row of costRows) {
      const agg = byProject.get(row.project_id) ?? {
        total_input_tokens: 0,
        total_output_tokens: 0,
        models: new Set<string>(),
        total_cost_usd: 0,
      };
      agg.total_cost_usd += row.amount_value;
      byProject.set(row.project_id, agg);
    }

    const result: AggregatedProject[] = [];
    for (const [project_id, agg] of byProject.entries()) {
      const meta = projectMeta[project_id];
      const total_tokens = agg.total_input_tokens + agg.total_output_tokens;
      const cost_per_million = total_tokens > 0 ? agg.total_cost_usd / (total_tokens / 1_000_000) : 0;
      const models_used = Array.from(agg.models).filter(Boolean).sort((a, b) => a.localeCompare(b));
      result.push({
        project_id,
        displayName: meta?.displayName?.trim() ? (meta.displayName as string) : project_id,
        department: meta?.department ?? "Unassigned",
        descriptor: meta?.descriptor ?? "",
        total_input_tokens: agg.total_input_tokens,
        total_output_tokens: agg.total_output_tokens,
        total_tokens,
        total_cost_usd: agg.total_cost_usd,
        cost_per_million,
        models_used,
      });
    }

    return result.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [usageRows, costRows, projectMeta]);

  const filtered = React.useMemo(() => {
    const s = search.trim().toLowerCase();
    return aggregated.filter((row) => {
      if (departmentFilter !== "All" && row.department !== departmentFilter) return false;
      if (!s) return true;
      const hay = [
        row.project_id,
        row.displayName,
        row.descriptor,
        ...row.models_used,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(s);
    });
  }, [aggregated, search, departmentFilter]);

  const kpis = React.useMemo(() => {
    const totals = filtered.reduce(
      (acc, r) => {
        acc.input += r.total_input_tokens;
        acc.output += r.total_output_tokens;
        acc.cost += r.total_cost_usd;
        return acc;
      },
      { input: 0, output: 0, cost: 0 }
    );
    const total_tokens = totals.input + totals.output;
    return { total_input: totals.input, total_output: totals.output, total_tokens, total_cost: totals.cost };
  }, [filtered]);

  function handleFileUpload(file: File, setter: (rows: any[]) => void) {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false,
      complete: (results) => {
        const data = Array.isArray(results.data) ? (results.data as any[]) : [];
        setter(data);
      },
      error: () => {
        setter([]);
      },
    });
  }

  function onExportCsv() {
    const rows = filtered.map((r) => ({
      project_id: r.project_id,
      displayName: r.displayName,
      department: r.department,
      descriptor: r.descriptor,
      total_input_tokens: r.total_input_tokens,
      total_output_tokens: r.total_output_tokens,
      total_tokens: r.total_tokens,
      total_cost_usd: r.total_cost_usd,
      cost_per_million: r.cost_per_million,
      models_used: r.models_used.join("; "),
    }));
    const csv = Papa.unparse(rows);
    downloadFile("ai-spend-aggregated.csv", csv);
  }

  function setMetaFor(projectId: string, patch: Partial<ProjectMeta>) {
    setProjectMeta((prev) => {
      const current = prev[projectId] ?? { department: "Unassigned", descriptor: "", displayName: undefined };
      const next = { ...current, ...patch } as ProjectMeta;
      return { ...prev, [projectId]: next };
    });
  }

  function mapperInput(
    section: "usage" | "cost",
    key: keyof ColumnMapperUsage | keyof ColumnMapperCost,
    label: string
  ) {
    const value = (columnMapper as any)[section][key] as string;
    return (
      <div className="flex flex-col gap-1">
        <label className="text-sm font-medium">{label}</label>
        <input
          className="border rounded px-3 py-2 text-sm bg-background"
          value={value}
          onChange={(e) =>
            setColumnMapper((prev) => ({
              ...prev,
              [section]: { ...(prev as any)[section], [key]: e.target.value },
            }))
          }
        />
      </div>
    );
  }

  return (
    <div className="w-full max-w-7xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-semibold mb-6">AI Spend Tracking Dashboard</h1>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <div className="border rounded-lg p-4">
          <h2 className="font-medium mb-2">Usage CSV</h2>
          <p className="text-sm mb-3">Expected columns: {columnMapper.usage.project_id}, {columnMapper.usage.model}, {columnMapper.usage.input_tokens}, {columnMapper.usage.output_tokens}</p>
          <input
            aria-label="Upload Usage CSV"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileUpload(f, setRawUsageRows);
            }}
            className="block w-full text-sm"
          />
        </div>
        <div className="border rounded-lg p-4">
          <h2 className="font-medium mb-2">Cost CSV</h2>
          <p className="text-sm mb-3">Expected columns: {columnMapper.cost.project_id}, {columnMapper.cost.amount_value}, {columnMapper.cost.amount_currency}, {columnMapper.cost.line_item}</p>
          <input
            aria-label="Upload Cost CSV"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileUpload(f, setRawCostRows);
            }}
            className="block w-full text-sm"
          />
        </div>
      </div>

      <details className="mb-6">
        <summary className="cursor-pointer select-none font-medium">Column Mapper (advanced)</summary>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <h3 className="text-sm font-semibold mb-2">Usage Columns</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {mapperInput("usage", "project_id", "Project ID")}
              {mapperInput("usage", "model", "Model")}
              {mapperInput("usage", "input_tokens", "Input Tokens")}
              {mapperInput("usage", "output_tokens", "Output Tokens")}
            </div>
          </div>
          <div>
            <h3 className="text-sm font-semibold mb-2">Cost Columns</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {mapperInput("cost", "project_id", "Project ID")}
              {mapperInput("cost", "amount_value", "Amount (USD)")}
              {mapperInput("cost", "amount_currency", "Currency")}
              {mapperInput("cost", "line_item", "Line Item")}
            </div>
          </div>
        </div>
      </details>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="border rounded-lg p-4">
          <div className="text-xs text-foreground/70">Total Input Tokens</div>
          <div className="text-xl font-semibold">{kpis.total_input.toLocaleString()}</div>
        </div>
        <div className="border rounded-lg p-4">
          <div className="text-xs text-foreground/70">Total Output Tokens</div>
          <div className="text-xl font-semibold">{kpis.total_output.toLocaleString()}</div>
        </div>
        <div className="border rounded-lg p-4">
          <div className="text-xs text-foreground/70">Total Tokens</div>
          <div className="text-xl font-semibold">{kpis.total_tokens.toLocaleString()}</div>
        </div>
        <div className="border rounded-lg p-4">
          <div className="text-xs text-foreground/70">Total Cost (USD)</div>
          <div className="text-xl font-semibold">${kpis.total_cost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-3 md:items-end mb-4">
        <div className="flex-1">
          <label className="text-sm font-medium">Search</label>
          <input
            type="text"
            className="mt-1 border rounded px-3 py-2 w-full"
            placeholder="Project name, ID, descriptor, or model"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div>
          <label className="text-sm font-medium">Department</label>
          <select
            className="mt-1 border rounded px-3 py-2 w-full"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value as Department | "All")}
          >
            <option value="All">All</option>
            <option value="CoS">CoS</option>
            <option value="S&M">S&M</option>
            <option value="R&D">R&D</option>
            <option value="G&A">G&A</option>
            <option value="Unassigned">Unassigned</option>
          </select>
        </div>
        <div>
          <button
            className="inline-flex items-center border rounded px-4 py-2 font-medium"
            onClick={onExportCsv}
            disabled={filtered.length === 0}
          >
            Export Enriched CSV
          </button>
        </div>
      </div>

      <div className="overflow-auto border rounded-lg">
        <table className="min-w-full text-sm">
          <thead className="bg-foreground/5">
            <tr>
              <th className="text-left p-2">Project</th>
              <th className="text-left p-2">Department</th>
              <th className="text-left p-2">Descriptor</th>
              <th className="text-right p-2">Input Tokens</th>
              <th className="text-right p-2">Output Tokens</th>
              <th className="text-right p-2">Total Tokens</th>
              <th className="text-right p-2">Total Cost (USD)</th>
              <th className="text-right p-2">Cost per 1M (USD)</th>
              <th className="text-left p-2">Models Used</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => (
              <tr key={row.project_id} className="border-t">
                <td className="p-2 align-top">
                  <div className="font-medium">{row.displayName}</div>
                  <div className="text-xs text-foreground/60">{row.project_id}</div>
                  <input
                    className="mt-2 border rounded px-2 py-1 w-full"
                    placeholder="Display Name (optional)"
                    value={projectMeta[row.project_id]?.displayName ?? ""}
                    onChange={(e) => setMetaFor(row.project_id, { displayName: e.target.value })}
                  />
                </td>
                <td className="p-2 align-top">
                  <select
                    className="border rounded px-2 py-1 w-full"
                    value={projectMeta[row.project_id]?.department ?? "Unassigned"}
                    onChange={(e) => setMetaFor(row.project_id, { department: e.target.value as Department })}
                  >
                    <option value="CoS">CoS</option>
                    <option value="S&M">S&M</option>
                    <option value="R&D">R&D</option>
                    <option value="G&A">G&A</option>
                    <option value="Unassigned">Unassigned</option>
                  </select>
                </td>
                <td className="p-2 align-top">
                  <input
                    className="border rounded px-2 py-1 w-full"
                    placeholder="Short description"
                    value={projectMeta[row.project_id]?.descriptor ?? ""}
                    onChange={(e) => setMetaFor(row.project_id, { descriptor: e.target.value })}
                  />
                </td>
                <td className="p-2 text-right align-top">{row.total_input_tokens.toLocaleString()}</td>
                <td className="p-2 text-right align-top">{row.total_output_tokens.toLocaleString()}</td>
                <td className="p-2 text-right align-top">{row.total_tokens.toLocaleString()}</td>
                <td className="p-2 text-right align-top">${row.total_cost_usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td className="p-2 text-right align-top">${row.cost_per_million.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td className="p-2 align-top">
                  <div className="max-w-xs whitespace-pre-wrap break-words">{row.models_used.join(", ")}</div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td className="p-4 text-center text-foreground/60" colSpan={9}>No data. Upload CSVs to begin.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}


