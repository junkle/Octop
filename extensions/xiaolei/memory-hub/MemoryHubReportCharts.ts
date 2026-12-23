import { parseExpressionAt, type AnyNode as Node } from "acorn";
import { use, init } from "echarts/core";
import { BarChart, LineChart, PieChart, RadarChart } from "echarts/charts";
import {
  LegendComponent,
  GridComponent,
  RadarComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

use([
  CanvasRenderer,
  BarChart,
  LineChart,
  PieChart,
  RadarChart,
  GridComponent,
  LegendComponent,
  RadarComponent,
]);

// Inspect literal data only. No script, formatter, plugin or option object from
// a report is evaluated or passed to the renderer.
function field(node: Node | undefined, key: string) {
  if (node?.type === "ObjectExpression") {
    for (const p of node.properties) {
      if (
        p.type === "Property" &&
        p.kind === "init" &&
        !p.computed &&
        (p.key.type === "Identifier"
          ? p.key.name === key
          : p.key.type === "Literal" && p.key.value === key)
      )
        return p.value;
    }
  }
}
function list(n?: Node) {
  if (n?.type !== "ArrayExpression" || n.elements.length > 100) return [];
  return n.elements;
}
function literal(n?: Node | null) {
  if (
    n?.type === "Literal" &&
    (typeof n.value === "string" || typeof n.value === "number")
  )
    return String(n.value).slice(0, 160);
  return "";
}
function numeric(n: Node | null) {
  if (
    n?.type === "UnaryExpression" &&
    n.operator === "-" &&
    n.argument.type === "Literal" &&
    typeof n.argument.value === "number"
  )
    return -n.argument.value;
  return n?.type === "Literal" && typeof n.value === "number" ? n.value : NaN;
}
function seriesText(n: Node | null) {
  return n?.type === "ArrayExpression"
    ? list(n).map(literal).join(" ")
    : literal(n);
}
function readConfig(node: Node) {
  const data = field(node, "data"),
    labels = list(field(data, "labels")).map(seriesText);
  const kind = literal(field(node, "type"));
  const sets = list(field(data, "datasets")).map((s, i) => ({
    name: literal(field(s ?? undefined, "label")) || "系列 " + (i + 1),
    type: literal(field(s ?? undefined, "type")) || kind,
    axis: literal(field(s ?? undefined, "yAxisID")),
    values: list(field(s ?? undefined, "data")).map(numeric),
  }));
  if (
    !labels.length ||
    labels.some((l) => !l) ||
    !sets.length ||
    sets.length > 10 ||
    sets.some(
      (s) =>
        s.values.length !== labels.length || !s.values.every(Number.isFinite),
    )
  )
    return;
  return {
    kind,
    labels,
    sets,
    horizontal: literal(field(field(node, "options"), "indexAxis")) === "y",
  };
}
type Series = NonNullable<ReturnType<typeof readConfig>>;
export function chartsFor(code: string) {
  const charts = new Map<string, Series>();
  const pattern =
    /\bnew\s+Chart\s*\(\s*document\.getElementById\(\s*['"]([\w-]+)['"]\s*\)\s*,\s*(?=\{)/g;
  let count = 0;
  for (const match of code.matchAll(pattern)) {
    if (++count > 100) break;
    try {
      const offset = match.index! + match[0].length;
      const chart = readConfig(
        parseExpressionAt(code.slice(offset, offset + 65536), 0, {
          ecmaVersion: 2022,
        }),
      );
      if (chart) charts.set(match[1], chart);
    } catch {
      /* Unknown chart syntax has a visible placeholder. */
    }
  }
  return charts;
}

function options(c: Series, width: number, height: number) {
  const { kind, labels, sets, horizontal } = c;
  const series = sets[0];
  if (kind === "pie" || kind === "doughnut") {
    return {
      series: [
        {
          type: "pie",
          radius: [kind === "pie" ? 0 : "38%", "63%"],
          label: {
            formatter: "{b}\n{c}",
            width: Math.floor(width * 0.23),
            overflow: "break",
            fontSize: 12,
          },
          data: labels.map((name, i) => ({ name, value: series.values[i] })),
        },
      ],
    };
  }
  if (kind === "radar") {
    return {
      radar: {
        radius: "57%",
        indicator: labels.map((name) => ({ name })),
        axisName: { fontSize: 11, color: "#354763" },
      },
      series: [
        {
          type: "radar",
          areaStyle: { opacity: 0.16 },
          data: sets.map((s) => ({ name: s.name, value: s.values })),
        },
      ],
    };
  }
  if (sets.some((s) => !["bar", "line"].includes(s.type)))
    throw new Error("Unsupported chart");
  const axes = Array.from(new Set(sets.map((s) => s.axis)));
  const category = {
    type: "category",
    data: labels,
    axisLabel: {
      color: "#354763",
      fontSize: 12,
      overflow: "truncate",
      width: horizontal
        ? Math.min(210, width * 0.32)
        : Math.max(40, width / labels.length - 10),
    },
  };
  const values = axes.map((_, i) => ({
    type: "value",
    splitLine: { show: i === 0, lineStyle: { color: "#e3e9f1" } },
  }));
  const legend = sets.length > 1;
  return {
    legend: { show: legend, top: 0, textStyle: { fontSize: 11 } },
    grid: {
      top: legend ? 40 : 22,
      left: 8,
      right: horizontal ? 65 : 16,
      bottom: 6,
      containLabel: true,
    },
    xAxis: horizontal ? values : category,
    yAxis: horizontal ? category : values,
    series: sets.map((s) => ({
      type: s.type,
      name: s.name,
      data: s.values,
      barMaxWidth: 65,
      [horizontal ? "xAxisIndex" : "yAxisIndex"]: axes.indexOf(s.axis),
      label: {
        show: labels.length <= 16,
        position: horizontal ? "right" : "top",
        fontSize: height < 230 ? 11 : 13,
        color: "#234268",
      },
      labelLayout: { hideOverlap: true },
    })),
  };
}

export function replaceCharts(
  slide: Element,
  charts: ReturnType<typeof chartsFor>,
) {
  const tables: Series[] = [];
  let unavailable = 0;
  for (const canvas of slide.querySelectorAll("canvas")) {
    const spec = charts.get(canvas.id);
    if (!spec || tables.length >= 8) {
      canvas.replaceWith("图表依赖原始脚本，无法安全预览");
      unavailable++;
      continue;
    }
    tables.push(spec);
    const width = Math.min(1280, Math.max(160, canvas.width)),
      height = Math.min(720, Math.max(100, canvas.height));
    try {
      const chart = init(document.createElement("canvas"), undefined, {
        width,
        height,
        devicePixelRatio: 1.5,
      });
      try {
        chart.setOption({
          animation: false,
          color: [
            "#2865bc",
            "#70afe1",
            "#ef9034",
            "#288c78",
            "#8465be",
            "#98adc6",
          ],
          ...options(spec, width, height),
        });
        const img = canvas.ownerDocument.createElement("img");
        img.width = width;
        img.height = height;
        img.alt = "图表 " + tables.length;
        img.setAttribute("style", canvas.getAttribute("style") || "");
        img.className = canvas.className;
        img.id = canvas.id;
        img.src = chart.getDataURL({ type: "png" });
        canvas.replaceWith(img);
      } finally {
        chart.dispose();
      }
    } catch {
      canvas.replaceWith("请在「图表数据」中查看数值");
      unavailable++;
    }
  }
  return { tables, unavailable };
}
