import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Select } from "antd";
import { LeftOutlined, RightOutlined } from "@ant-design/icons";
import { chartsFor, replaceCharts } from "./MemoryHubReportCharts";
import "./MemoryHubReport.less";

function deckFor(html: string) {
  // A template keeps parsing inert, including image and external script URLs.
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  const slides = Array.from(root.querySelectorAll("#stage > section.slide"));
  if (!slides.length) return;
  const code = Array.from(
    root.querySelectorAll("script:not([src])"),
    (s) => s.textContent || "",
  ).join("\n");
  root
    .querySelectorAll("script,link,base,meta,iframe,object,embed")
    .forEach((e) => e.remove());
  const styles = Array.from(
    root.querySelectorAll("style"),
    (s) => s.outerHTML,
  ).join("");
  const titles = slides.map((s, i) => ({
    value: i,
    label:
      i +
      1 +
      " · " +
      (
        s.getAttribute("data-title") ||
        s.querySelector("h2,h1")?.textContent ||
        "报告"
      )
        .trim()
        .slice(0, 90),
  }));
  return { slides, titles, styles, charts: chartsFor(code) };
}

type Props = { html: string; title: string; header: string };
export default function ReportDeck(props: Props) {
  const deck = useMemo(() => deckFor(props.html), [props.html]);
  return deck ? (
    <Pages {...props} deck={deck} />
  ) : (
    <iframe
      title={props.title}
      sandbox=""
      referrerPolicy="no-referrer"
      srcDoc={props.header + props.html}
      style={{ width: "100%", height: "75vh", border: 0 }}
    />
  );
}
function Pages({
  deck,
  header,
  title,
}: Props & { deck: NonNullable<ReturnType<typeof deckFor>> }) {
  const [page, turn] = useState(0),
    [numbers, show] = useState(false),
    [full, zoom] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const [scale, resize] = useState(1);
  const start = useRef<number | null>(null);
  const total = deck.slides.length;
  const preview = useMemo(() => {
    const slide = deck.slides[page].cloneNode(true) as HTMLElement;
    slide.classList.add("active");
    const charts = replaceCharts(slide, deck.charts);
    const style =
      "<style>html,body{margin:0!important;width:1280px!important;height:720px!important;overflow:hidden!important}#stage{position:static!important;display:block!important}#stage>.slide{display:flex!important;transform:none!important;animation:none!important;box-shadow:none!important}#stage *{animation:none!important;transition:none!important}</style>";
    return {
      ...charts,
      src:
        header +
        deck.styles +
        style +
        '<div id="stage">' +
        slide.outerHTML +
        "</div>",
    };
  }, [deck, header, page]);
  useEffect(() => {
    const el = viewport.current;
    if (!el || numbers) return;
    const fit = () =>
      resize(Math.min(el.clientWidth / 1280, el.clientHeight / 720));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [numbers]);
  function go(n: number) {
    turn(Math.max(0, Math.min(total - 1, n)));
    show(false);
    viewport.current?.scrollTo(0, 0);
  }
  return (
    <div
      className="xl-deck"
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest("input,[role=combobox]")) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          go(page + (e.key === "ArrowRight" ? 1 : -1));
        }
      }}
    >
      <div className="xl-deck-tools">
        <Button
          aria-label="上一页"
          icon={<LeftOutlined />}
          disabled={!page}
          onClick={() => go(page - 1)}
        />
        <b>
          {page + 1} / {total}
        </b>
        <Button
          aria-label="下一页"
          icon={<RightOutlined />}
          disabled={page === total - 1}
          onClick={() => go(page + 1)}
        />
        <Select
          aria-label="报告目录"
          showSearch
          optionFilterProp="label"
          options={deck.titles}
          value={page}
          onChange={go}
        />
        <Button disabled={numbers} onClick={() => zoom(!full)}>
          {full ? "适应窗口" : "原始尺寸"}
        </Button>
        {preview.tables.length > 0 && (
          <Button onClick={() => show(!numbers)}>
            {numbers ? "返回报告" : "图表数据"}
          </Button>
        )}
      </div>
      <div
        className="xl-deck-frame"
        ref={viewport}
        tabIndex={0}
        data-zoom={full || numbers}
        onTouchStart={(e) => {
          start.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (full || numbers || start.current === null) return;
          const dx = e.changedTouches[0].clientX - start.current;
          if (Math.abs(dx) > 60) go(page + (dx < 0 ? 1 : -1));
          start.current = null;
        }}
      >
        {numbers ? (
          <div className="xl-deck-values">
            {preview.tables.map((d, i) => (
              <table key={i}>
                <caption>图表 {i + 1} · 原始数值</caption>
                <thead>
                  <tr>
                    <th>项目</th>
                    {d.sets.map((s, j) => (
                      <th key={j}>{s.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.labels.map((l, j) => (
                    <tr key={j}>
                      <th>{l}</th>
                      {d.sets.map((s, k) => (
                        <td key={k}>{s.values[j]}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        ) : (
          <iframe
            key={page}
            title={title}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={preview.src}
            style={{
              transform: full
                ? "none"
                : "translate(-50%, -50%) scale(" + scale + ")",
            }}
          />
        )}
      </div>
      <small>
        使用上方目录或翻页按钮浏览。
        {preview.tables.length > 0
          ? "图表由原始数值重绘，未执行原报告脚本。"
          : ""}
        {preview.unavailable ? "部分图表无法重绘。" : ""}
      </small>
    </div>
  );
}
