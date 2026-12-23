import {
  channelLabel as label,
  Focus,
  periodOf,
  useSaved,
  detailLabel,
  detailText,
  missingDetail,
  multipleDetails,
  unknownDetails,
  Catalog,
  Timeline,
  Trail,
  ProfileLinks,
  RowFacts,
  Backlinks,
  type Profile,
  type Project,
  type Region,
} from "./MemoryHubEvidence";
import { RelationMap } from "./MemoryHubLinks";
import { useState, type ReactNode } from "react";
import { Button, Input, Pagination, Select, Alert } from "antd";
import {
  Network,
  Building2,
  MapPin,
  FileText,
  Users,
  Boxes,
  GitBranch,
  BarChart3,
  Search,
  ArrowRight,
  ChevronRight,
} from "lucide-react";
import "./MemoryHubMarket.less";
export type Doc = {
  id: string;
  name: string;
  topic: string;
  area: string;
  subject: string;
  date: string;
};
export type Row = {
  name: string;
  area: string;
  office: string;
  channel: string;
  states: string;
  industry?: string;
  sub?: string;
  level?: string;
  capacity?: number | null;
  windowAmount?: number | null;
  windowRef?: string | null;
  windowMatchCount?: number;
  seen: string | null;
  moved: boolean;
  threshold: boolean;
  candidate: string | null;
  references: string[][];
};
export type Batch = {
  period?: {
    assigned: string;
    dates: string[];
    window: string;
    pending: boolean;
    sheets: string[][];
  };
  at: number;
  profiles?: Profile[];
  projects?: Project[];
  regional?: Region[];
  pool: {
    area: string;
    date: string;
    total: number;
    yes: number;
    no: number;
  }[];
  allocations: Row[];
  insights: { area: string; channel: string; fields: Record<string, string> }[];
};
export type Market = {
  docs: Doc[];
  groups: { area: string; topic: string; count: number; structured: number }[];
  batch?: Batch;
};
export type Location = {
  tab: number;
  product?: string;
  keyword?: string;
  leads?: boolean;
  step?: number;
  gaps?: boolean;
  industry?: string;
  area?: string;
  id?: string;
  channel?: string;
  row?: Row;
  status?: string;
  diff?: string;
};
export type Go = (to: Location) => void;
export type Props = {
  market: Market;
  clients: {
    products?: string[];
    owner?: string;
    industry?: string;
    name: string;
    area: string;
    id: string;
    date: string | null;
  }[];
  channels: { name: string; area: string; count: number }[];
  renderClient: (
    loc: Location,
    go: Go,
    links: (name: string, id: string) => ReactNode,
  ) => ReactNode;
  renderReport: (doc: Doc, close: () => void) => ReactNode;
};
const labels = [
  "经营全景",
  "客户关系",
  "渠道分析",
  "公海分配",
  "报备与成交",
  "区域市场",
  "销售团队",
  "渠道运营",
  "线索核查",
  "产品反查",
];
const topics = [
  "",
  "客户分析",
  "单渠道分析",
  "公海池客户分配",
  "公海池与成交分析",
  "区域市场分析",
  "销售团队分析",
  "渠道运营",
];
const icons = [
  Network,
  Building2,
  Boxes,
  GitBranch,
  BarChart3,
  MapPin,
  Users,
  FileText,
];
const distinct = (v: string[]) =>
  [...new Set(v)].sort((a, b) => a.localeCompare(b, "zh"));
const count = (n: number) => n.toLocaleString("zh-CN");
const test = (txt: string, q: string) =>
  txt.toLowerCase().includes(q.trim().toLowerCase());
const status: Record<string, string> = {
  "": "全部分配",
  "01": "转为已报备",
  "10": "转为未报备",
  "11": "持续已报备",
  "00": "持续未报备",
  other: "待核对",
};
const code = (a: Row) =>
  status[a.states.slice(-2)] ? a.states.slice(-2) : "other";

function Filter({
  all,
  v,
  on,
  opts,
}: {
  all: string;
  v: string;
  on: (v: string) => void;
  opts: string[];
}) {
  return (
    <Select
      style={{ minWidth: 132, maxWidth: 220 }}
      aria-label={all}
      value={v}
      showSearch
      optionFilterProp="label"
      options={[
        { value: "", label: all },
        ...opts.map((x) => ({ value: x, label: x })),
      ]}
      onChange={on}
    />
  );
}
function Page({
  total,
  page,
  turn,
  size = 7,
}: {
  total: number;
  page: number;
  turn: (v: number) => void;
  size?: number;
}) {
  return total > size ? (
    <Pagination
      simple
      size="small"
      current={page}
      pageSize={size}
      showSizeChanger={false}
      total={total}
      onChange={turn}
    />
  ) : null;
}
function Documents({
  docs,
  open,
  title,
}: {
  docs: Doc[];
  open: (d: Doc) => void;
  title: string;
}) {
  const [q, search] = useState(""),
    [page, turn] = useState(1);
  const rows = docs.filter((d) =>
    test([d.area, d.subject, d.name, d.date].join(" "), q),
  );
  return (
    <div className="xe-panel xm-docs">
      <div className="xe-line">
        <b>
          {title} · {rows.length}
        </b>
        <small>点选查看原文</small>
      </div>
      {docs.length > 5 && (
        <Input
          value={q}
          allowClear
          placeholder="搜索报告、区域或日期"
          prefix={<Search size={14} />}
          onChange={(e) => {
            search(e.target.value);
            turn(1);
          }}
        />
      )}
      {rows.slice((page - 1) * 6, page * 6).map((d) => (
        <button key={d.id + d.name} className="xm-doc" onClick={() => open(d)}>
          <FileText size={16} />
          <span>
            {d.name}
            <small>
              {d.area}
              {d.subject ? " · " + d.subject : ""}
            </small>
          </span>
          <ChevronRight size={14} />
        </button>
      ))}
      {!rows.length && <small>当前范围没有匹配的报告</small>}
      <Page total={rows.length} page={page} turn={turn} size={6} />
    </div>
  );
}
function Allocations({
  data,
  open,
  batch,
  go,
  loc,
}: {
  data: Props;
  open: (doc: Doc) => void;
  batch: Batch;
  go: Go;
  loc: Location;
}) {
  const [office, setOffice] = useSaved(loc, "office", ""),
    [ch, setChannel] = useSaved(loc, "ch", loc.channel || ""),
    [q, query] = useSaved(loc, "q", loc.row?.name || ""),
    [kind, change] = useSaved(loc, "kind", loc.status ?? (loc.row ? "" : "01")),
    [mode, check] = useSaved(loc, "mode", loc.diff || ""),
    [page, turn] = useSaved(loc, "page", 1),
    [at, pick] = useSaved(loc, "at", 0);
  const { days: sheetDates, assigned, end, window: range } = periodOf(batch);
  const base = batch.allocations.filter(
    (a) => !loc.area || a.area === loc.area,
  );
  const filtered = base.filter(
    (a) =>
      (!loc.row ||
        q !== loc.row.name ||
        (a.area === loc.row.area && a.name === loc.row.name)) &&
      (!office || a.office === office) &&
      (!ch || a.channel === ch) &&
      test([a.name, a.channel, a.seen || ""].join(" "), q),
  );
  const group = filtered.filter((a) => !kind || code(a) === kind);
  const rows = group.filter((a) => !mode || label(a) === mode);
  const pageRows = rows.slice((page - 1) * 7, page * 7),
    sel = pageRows[at] || pageRows[0];
  function reset() {
    turn(1);
    pick(0);
  }
  return (
    <>
      <div className="xe-line xe-tools">
        <Filter
          all="全部代表处"
          opts={distinct(base.map((a) => a.office))}
          v={office}
          on={(v) => {
            setOffice(v);
            reset();
          }}
        />
        <Filter
          all="全部分配渠道"
          opts={distinct(base.map((a) => a.channel))}
          v={ch}
          on={(v) => {
            setChannel(v);
            reset();
          }}
        />
        <Input
          style={{ maxWidth: 225 }}
          allowClear
          value={q}
          placeholder="搜索客户或渠道"
          prefix={<Search size={14} />}
          onChange={(e) => {
            query(e.target.value);
            reset();
          }}
        />
        <button
          onClick={() => {
            setOffice("");
            setChannel("");
            query("");
            change("01");
            check("");
            reset();
          }}
        >
          恢复默认
        </button>
        <small>
          {assigned} 分配 · 报备对比 {sheetDates[sheetDates.length - 2]} → {end}
        </small>
      </div>
      <div className="xe-cards xm-status">
        {["01", "10", "11", "00", "other", ""].map((k) => (
          <button
            key={k}
            aria-pressed={kind === k}
            onClick={() => {
              change(k);
              check("");
              reset();
            }}
          >
            {status[k]}
            <strong>
              {count(
                k
                  ? filtered.filter((a) => code(a) === k).length
                  : filtered.length,
              )}
            </strong>
          </button>
        ))}
      </div>
      <div className="xe-line xe-tools xm-check">
        <b>渠道核对</b>
        <small>
          {status[kind]} · {count(group.length)} 条
        </small>
        {[
          "同一渠道",
          "渠道名不同",
          "跨代表处",
          missingDetail,
          multipleDetails,
          ...(group.some((r) => detailLabel(r) === unknownDetails)
            ? [unknownDetails]
            : []),
        ].map((k) => (
          <button
            key={k}
            aria-pressed={mode === k}
            onClick={() => {
              check(mode === k ? "" : k);
              reset();
            }}
          >
            {k} · {count(group.filter((a) => label(a) === k).length)}
          </button>
        ))}
      </div>
      <div className="xe-split">
        <div className="xe-panel">
          <div className="xm-row">
            <b>分配客户 · {count(rows.length)}</b>
            <b>分配渠道 / 交货渠道</b>
            <b>核对结果</b>
          </div>
          {pageRows.map((a, i) => (
            <button
              key={a.name + a.area}
              className="xm-row"
              aria-pressed={sel === a}
              onClick={() => pick(i)}
            >
              <span>
                {a.name}
                <small>{a.office}</small>
              </span>
              <span>
                {a.channel}
                <small>
                  {a.seen
                    ? "→ " + a.seen
                    : a.windowMatchCount === 0
                    ? "无交货明细"
                    : (a.windowMatchCount || 0) > 1
                    ? "多个匹配待核实"
                    : "交货渠道待核实"}
                </small>
              </span>
              <span>
                {a.seen ? label(a) : detailText(a)}
                {a.seen && a.windowAmount != null && (
                  <small>{a.windowAmount.toLocaleString("zh-CN")} 元</small>
                )}
              </span>
            </button>
          ))}
          {!sel && <small>没有符合这些条件的记录。</small>}
          <Page
            total={rows.length}
            page={page}
            turn={(v) => {
              turn(v);
              pick(0);
            }}
          />
        </div>
        <div className="xe-panel">
          {sel ? (
            <>
              <b>{sel.name}</b>
              <small>
                {sel.area} · {sel.office} · {status[code(sel)]}
              </small>
              <Timeline row={sel} batch={batch} />
              {batch.profiles && (
                <RowFacts row={sel} data={data} go={go} open={open} />
              )}
              {!batch.profiles &&
                (
                  [
                    ["分配渠道", sel.channel],
                    ["窗口渠道", sel.seen],
                  ] as const
                ).map(([l, v]) => (
                  <div className="xe-field" key={l}>
                    <small>{l}</small>
                    {v ? (
                      <button onClick={() => go({ tab: 2, channel: v })}>
                        {v}
                        <ChevronRight size={14} />
                      </button>
                    ) : (
                      detailText(sel)
                    )}
                  </div>
                ))}
              {sel.candidate && (
                <button
                  className="xe-link"
                  onClick={() => go({ tab: 1, id: sel.candidate! })}
                >
                  查看同战区同名客户候选 <ArrowRight size={14} />
                </button>
              )}
              <details className="xe-evidence">
                <summary>查看来源文件短码与行号</summary>
                {sel.references.map((rr, i) => (
                  <div key={i}>
                    <b>
                      {i
                        ? sheetDates[i - 1] +
                          " " +
                          (batch.period?.sheets[i - 1]?.join(" / ") ||
                            "公海快照")
                        : assigned + " 分配名单"}
                    </b>
                    {rr.map((r) => (
                      <small key={r}>
                        {r.split("/")[0]} · 第 {r.split("/")[1]} 行
                      </small>
                    ))}
                    {!rr.length && <small>无匹配行</small>}
                  </div>
                ))}
              </details>
            </>
          ) : (
            <small>请先选择分配记录</small>
          )}
        </div>
      </div>
      <p>
        按战区和规范化客户名称匹配 {range}{" "}
        的成交分析明细。未匹配到明细时无法判断成交情况，匹配到多条时需核实渠道。交货窗口可能包含分配前的业务。
      </p>
    </>
  );
}
function Channels({
  data,
  loc,
  go,
  open,
}: {
  data: Props;
  loc: Location;
  go: Go;
  open: (d: Doc) => void;
}) {
  const [q, search] = useSaved(loc, "q", ""),
    [page, turn] = useSaved(loc, "page", 1),
    [pos, pick] = useSaved(loc, "pos", 0);
  const batch = data.market.batch;
  const list = data.channels.filter(
    (c) => (!loc.area || loc.area === c.area) && test(c.name, q),
  );
  const part = list.slice((page - 1) * 8, page * 8);
  const sel = loc.channel
    ? list.find((c) => c.name === loc.channel)
    : part[pos];
  const reports = sel
    ? data.market.docs.filter(
        (d) =>
          d.topic === topics[2] &&
          d.subject === sel.name &&
          d.area === sel.area,
      )
    : [];
  const rows = sel
    ? batch?.allocations.filter((a) => a.channel === sel.name) || []
    : [];
  const notes =
    batch?.insights.filter(
      (i) => i.channel === sel?.name && i.area === sel?.area,
    ) || [];
  return (
    <div className="xm-columns">
      <div className="xe-panel">
        <b>渠道目录 · {list.length}</b>
        {loc.channel ? (
          <button className="xe-link" onClick={() => go({ tab: 2 })}>
            全部渠道
          </button>
        ) : (
          <>
            <Input
              allowClear
              value={q}
              onChange={(e) => {
                search(e.target.value);
                turn(1);
                pick(0);
              }}
              prefix={<Search size={14} />}
              placeholder="搜索真实渠道名称"
            />
            {part.map((c, i) => (
              <button
                key={c.name + c.area}
                className="xm-channel"
                aria-pressed={sel === c}
                onClick={() => pick(i)}
              >
                <span>
                  {c.name}
                  <small>
                    {c.area} · {c.count} 份文件
                  </small>
                </span>
                <ChevronRight size={14} />
              </button>
            ))}
            <Page
              total={list.length}
              page={page}
              turn={(v) => {
                turn(v);
                pick(0);
              }}
              size={8}
            />
          </>
        )}
      </div>
      <div>
        {sel ? (
          <>
            <div className="xe-panel">
              <h3>{sel.name}</h3>
              <RelationMap data={data} go={go} channel={sel.name} />
              <div className="xe-line xe-tools">
                <button onClick={() => go({ tab: 5, area: sel.area })}>
                  {sel.area} · 区域市场 <ArrowRight size={13} />
                </button>
                {batch && (
                  <button
                    onClick={() =>
                      go({ tab: 3, channel: sel.name, status: "" })
                    }
                  >
                    分配客户 {rows.length} 家 <ArrowRight size={13} />
                  </button>
                )}
                {rows.length > 0 && (
                  <button
                    onClick={() =>
                      go({ tab: 3, channel: sel.name, status: "01" })
                    }
                  >
                    转为已报备 {rows.filter((r) => code(r) === "01").length} 家
                  </button>
                )}
              </div>
              <small>
                目录归属 · {sel.area}　全部分配 {rows.length} 条 · 跨战区{" "}
                {rows.filter((r) => r.area !== sel.area).length} 条
              </small>
              {batch?.profiles && (
                <>
                  <div className="xe-line">
                    <button
                      className="xe-link"
                      onClick={() => go({ tab: 8, channel: sel.name })}
                    >
                      核对该渠道的分配变化 →
                    </button>
                    <button
                      className="xe-link"
                      onClick={() =>
                        go({
                          tab: 3,
                          area: sel.area,
                          channel: sel.name,
                          status: "",
                        })
                      }
                    >
                      仅看本战区分配 →
                    </button>
                  </div>
                  <ProfileLinks
                    data={data}
                    go={go}
                    open={open}
                    name={sel.name}
                  />
                </>
              )}
              {notes.map((n, i) => (
                <details key={i} className="xe-evidence">
                  <summary>查看渠道分析要点</summary>
                  {Object.entries(n.fields).map(([k, v]) => (
                    <p key={k}>
                      <b>{k}</b>　{v}
                    </p>
                  ))}
                </details>
              ))}
              {rows.length > 0 && (
                <div className="xe-line xe-quick">
                  {rows.slice(0, 4).map((r) => (
                    <button
                      key={r.name + r.area}
                      onClick={() => go({ tab: 3, row: r })}
                    >
                      {r.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Documents
              key={sel.name}
              docs={reports}
              open={open}
              title="渠道报告"
            />
          </>
        ) : (
          <p>未找到匹配的渠道</p>
        )}
      </div>
    </div>
  );
}
function View({
  data,
  loc,
  go,
  open,
}: {
  data: Props;
  loc: Location;
  go: Go;
  open: (d: Doc) => void;
}) {
  const { market: m, clients, channels } = data,
    { tab, area } = loc;
  const scoped = (x: { area: string }) => !area || x.area === area;
  const docs = m.docs.filter(scoped);
  const groups = m.groups.filter(scoped);
  const rows = m.batch?.allocations.filter(scoped);
  const totals = topics.map((t) =>
    groups.filter((g) => g.topic === t).reduce((n, g) => n + g.count, 0),
  );
  const total = totals.reduce((s, v) => s + v, 0);
  const n = (k: number) =>
    k === 1
      ? clients.filter(scoped).length
      : k === 2
      ? channels.filter(scoped).length
      : k === 3 && rows
      ? rows.length
      : docs.filter((d) => d.topic === topics[k]).length;
  const unit = (k: number) =>
    k === 1
      ? "家客户"
      : k === 2
      ? "个渠道"
      : k === 3 && rows
      ? "条分配"
      : "份报告";
  const docsFor = docs.filter((d) => d.topic === topics[tab]);
  const fresh = rows?.filter((a) => code(a) === "01");
  const openTab = (k: number) => go({ tab: k, area });
  const pool = m.batch?.pool.filter(scoped) || [];
  const areas = distinct(
    m.groups.filter((g) => !tab || g.topic === topics[tab]).map((g) => g.area),
  );
  const focus = area && areas.includes(area) ? area : "";
  const stats = distinct(pool.map((s) => s.date)).map((d) => {
    const list = pool.filter((x) => x.date === d),
      total = list.reduce((n, g) => n + g.total, 0),
      yes = list.reduce((n, g) => n + g.yes, 0);
    return { date: d, total, yes };
  });
  if (tab === 8 || tab === 9)
    return m.batch?.profiles ? (
      tab === 8 ? (
        <Trail data={data} go={go} loc={loc} open={open} />
      ) : (
        <Catalog data={data} go={go} loc={loc} open={open} />
      )
    ) : (
      <Alert type="info" message="关联资料暂不可用" />
    );
  if (tab === 1)
    return (
      <>
        {data.renderClient(loc, go, (name, id) => (
          <>
            {m.batch && <RelationMap data={data} go={go} id={id} />}
            <Backlinks data={data} go={go} name={name} />
          </>
        ))}
      </>
    );
  return (
    <>
      <div className="xe-line xe-tools">
        <Filter
          all="全部区域"
          v={focus}
          opts={area && !focus ? [area, ...areas] : areas}
          on={(v) => go({ tab, area: v })}
        />
        <b>{tab ? topics[tab] : "AI 知识库"}</b>
        <small>
          {tab
            ? count(totals[tab]) +
              " 份文件 · " +
              docsFor.length +
              " 份可预览报告"
            : count(total) +
              " 份普通业务文件 · " +
              count(docs.length) +
              " 份非客户画像报告"}
        </small>
      </div>
      {!m.batch && (
        <Alert
          showIcon
          type="info"
          message="分配清单和月末状态暂不可用，可先查阅各类原始报告。"
        />
      )}
      {tab === 0 ? (
        <>
          {m.batch?.profiles && rows && (
            <Focus data={data} go={go} loc={loc} rows={rows} />
          )}
          <div className="xe-split">
            <div className="xm-map">
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {[1, 2, 3, 4, 5, 6, 7].map((k, i) => (
                  <line
                    key={k}
                    x1="50"
                    y1="50"
                    x2={i < 4 ? 18 : 82}
                    y2={i < 4 ? 12.5 + 25 * i : 16.667 + (i - 4) * 33.333}
                  />
                ))}
              </svg>
              <div className="xm-hub">
                <Network size={23} />
                <b>销售经营</b>
                <small>{area || "全部区域"}</small>
              </div>
              {[
                [1, 2, 3, 4],
                [5, 6, 7],
              ].map((ks, i) => (
                <div className="xm-side" key={i}>
                  {ks.map((k) => {
                    const Icon = icons[k];
                    return (
                      <button key={k} onClick={() => openTab(k)}>
                        <b>
                          <Icon size={16} />
                          {labels[k]}
                        </b>
                        <small>
                          {count(n(k))} {unit(k)}
                        </small>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="xe-panel xm-actions">
              <b>从业务问题开始</b>
              {m.batch?.profiles && (
                <>
                  <button onClick={() => openTab(8)}>
                    报备变化核查{" "}
                    <small>
                      {periodOf(m.batch).days.slice(-2).join(" → ")} ·{" "}
                      {rows?.filter((r) => r.states.slice(-2) === "01").length}{" "}
                      条转为已报备
                    </small>
                  </button>
                  <button onClick={() => go({ tab: 8, leads: true, area })}>
                    按产品找线索{" "}
                    <small>四期未报备 · 渠道行业经验与产品记录</small>
                  </button>
                </>
              )}
              <button onClick={() => openTab(2)}>
                每个渠道分到了哪些客户？
                <small>{n(2)} 个渠道 · 查看分配名单与渠道报告</small>
              </button>
              {!m.batch?.profiles && fresh && (
                <button
                  onClick={() =>
                    go({ tab: 3, area, status: "01", diff: "渠道名不同" })
                  }
                >
                  哪些报备变化需要核对渠道？
                  <small>
                    {fresh.length} 条转为已报备，其中{" "}
                    {fresh.filter((a) => label(a) === "渠道名不同").length}{" "}
                    条渠道名不同
                  </small>
                </button>
              )}
              <button onClick={() => openTab(5)}>
                区域市场有哪些分析？
                <small>{n(5)} 份区域报告 · 按区域和报告名检索</small>
              </button>
              <button onClick={() => openTab(6)}>
                销售团队有哪些业务进展？
                <small>{n(6)} 份团队报告 · 查看项目和活动分析</small>
              </button>
            </div>
          </div>
          <p>
            点击节点展开名单、关联和原始报告。文件数包含同主题不同格式，报告数只统计可预览的
            HTML。
          </p>
        </>
      ) : tab === 2 ? (
        <Channels data={data} loc={loc} go={go} open={open} />
      ) : (
        <>
          {tab === 3 && m.batch && (
            <Allocations
              data={data}
              open={open}
              batch={m.batch}
              go={go}
              loc={loc}
            />
          )}
          {(tab === 5 || tab === 6) && m.batch?.profiles && (
            <Catalog data={data} open={open} go={go} loc={loc} />
          )}
          <div className={tab === 3 ? "" : "xm-columns"}>
            {tab === 4 ? (
              <div className="xe-panel">
                <b>公海清单 · 快照报备率</b>
                {m.batch?.profiles && (
                  <button className="xe-link" onClick={() => openTab(8)}>
                    按分配前快照核查报备与交货 →
                  </button>
                )}
                {stats.map((s) => (
                  <div key={s.date} className="xe-rate">
                    <div className="xe-line">
                      <b>
                        {s.date.slice(0, 4)} / {s.date.slice(4, 6)} /{" "}
                        {s.date.slice(6)}
                      </b>
                      <b>{((s.yes * 100) / s.total).toFixed(1)}%</b>
                    </div>
                    <small>
                      已报备 {count(s.yes)} / 清单 {count(s.total)} 条
                    </small>
                  </div>
                ))}
                <small>各期清单独立统计，客户可能重复出现。</small>
                <button className="xe-link" onClick={() => openTab(3)}>
                  跟踪分配客户的报备变化 <ArrowRight size={15} />
                </button>
              </div>
            ) : tab !== 3 ? (
              <div className="xe-panel">
                <b>报告覆盖区域</b>
                {areas.map((a) => (
                  <button
                    key={a}
                    className="xm-channel"
                    aria-pressed={a === area}
                    onClick={() => go({ tab, area: area === a ? "" : a })}
                  >
                    {a}
                    <small>
                      {
                        m.docs.filter(
                          (d) => d.area === a && d.topic === topics[tab],
                        ).length
                      }{" "}
                      份报告
                    </small>
                  </button>
                ))}
                {area && (
                  <>
                    <b>关联业务</b>
                    {[1, 2, 3, 5, 6]
                      .filter((k) => k !== tab && n(k) > 0)
                      .map((k) => (
                        <button
                          className="xe-link"
                          key={k}
                          onClick={() => openTab(k)}
                        >
                          {labels[k]} · {n(k)} <ArrowRight size={14} />
                        </button>
                      ))}
                  </>
                )}
              </div>
            ) : null}
            <Documents
              docs={docsFor}
              open={open}
              title={topics[tab] + "原文"}
            />
          </div>
        </>
      )}
    </>
  );
}
export default function MarketView(data: Props) {
  const [stack, set] = useState<Location[]>([{ tab: 0 }]),
    [doc, open] = useState<Doc | null>(null);
  const loc = stack[stack.length - 1];
  function go(to: Location) {
    set([...stack.slice(-15), to]);
  }
  return (
    <>
      <div className="xe-line xe-nav xm-nav">
        {labels
          .slice(0, data.market.batch?.profiles ? 10 : 8)
          .map((title, k) => (
            <button
              key={k}
              aria-pressed={loc.tab === k}
              onClick={() => set([{ tab: k, area: loc.area }])}
            >
              {title}
            </button>
          ))}
      </div>
      {data.market.batch && (
        <div className="xf-dates">
          <span>分配批次 {periodOf(data.market.batch).assigned}</span>
          <span>报备截至 {periodOf(data.market.batch).end}</span>
          <span>交货 {periodOf(data.market.batch).window}</span>
          <span>
            校验{" "}
            {new Date(data.market.batch.at * 1000).toLocaleString("zh-CN", {
              timeZone: "Asia/Shanghai",
            })}
          </span>
          {data.market.batch.period?.pending && (
            <b>新一期资料尚未齐全，当前展示最近完整批次</b>
          )}
        </div>
      )}
      {stack.length > 1 && (
        <Button
          size="small"
          style={{ marginTop: 12 }}
          onClick={() => set(stack.slice(0, -1))}
        >
          ← 返回{labels[stack[stack.length - 2].tab]}
        </Button>
      )}
      <View
        key={JSON.stringify(loc) + stack.length}
        data={data}
        loc={loc}
        go={go}
        open={open}
      />
      {doc && data.renderReport(doc, () => open(null))}
    </>
  );
}
