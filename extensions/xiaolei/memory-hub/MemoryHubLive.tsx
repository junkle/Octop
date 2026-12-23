import {
  lazy,
  Suspense,
  useRef,
  useEffect,
  useState,
  type CSSProperties,
} from "react";
import {
  Alert,
  Button,
  Input,
  Modal,
  Pagination,
  Select,
  Spin,
  theme,
} from "antd";
import {
  Network,
  MapPin,
  Users,
  Building2,
  FileText,
  Search,
  ChevronRight,
  RefreshCw,
  ArrowLeft,
  BookOpen,
} from "lucide-react";
import { getAuthToken } from "../../api/request";
import "./MemoryHubEnterprise.less";
import "./MemoryHubLive.less";
import MarketView, { type Market } from "./MemoryHubMarket";

type Customer = {
  id: string;
  name: string;
  level: string;
  area: string;
  owner: string;
  industry: string;
  products?: string[];
  currentProducts?: string[];
  history?: { id: string; date: string }[];
  brands?: string[];
  date: string | null;
};
type Channel = { name: string; area: string; count: number };
type List = { customers: Customer[]; channels: Channel[]; market?: Market };
type Report = { html: string; date: string; limited: boolean };
type Dimension = "area" | "industry" | "owner" | "level";
const dims: Dimension[] = ["area", "industry", "owner", "level"];
const labels = {
  area: "战区",
  industry: "行业",
  owner: "负责人",
  level: "客户等级",
};
const icons = {
  area: MapPin,
  industry: Building2,
  owner: Users,
  level: BookOpen,
};
const count = (n: number) => n.toLocaleString("en-US");
function useBusiness<T>(path: string, rev: number) {
  const auth = useRef<string | null>(null);
  const [result, store] = useState<{ key: string; data?: T; error?: string }>({
    key: "",
  });
  const key = path + "#" + rev;
  useEffect(() => {
    const ctrl = new AbortController();
    async function read() {
      const token = getAuthToken();
      if (!token) throw Error("请先登录 Octop。");
      const base = "/xl-memory/v1/";
      const r = await fetch(base + path, {
        headers: { Authorization: "Bearer " + token },
        signal: ctrl.signal,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (!r.ok)
        throw Error(
          r.status === 401
            ? "登录已过期，请重新登录。"
            : r.status === 403
            ? "仅限 Octop 管理员查看。"
            : r.status === 404
            ? "暂无可核对的授权报告，或当前权限已变化。"
            : r.status === 429
            ? "查询较多，请稍后刷新。"
            : "业务数据暂时无法读取，请稍后刷新。",
        );
      const data: T = await r.json();
      if (!ctrl.signal.aborted) {
        if (token !== getAuthToken())
          store({ key, error: "账号已变化，请刷新。" });
        else {
          auth.current = token;
          store({ key, data });
        }
      }
    }
    read().catch((e) => {
      if (!ctrl.signal.aborted)
        store({
          key,
          error: e instanceof TypeError ? "暂时无法连接业务服务。" : e.message,
        });
    });
    return () => ctrl.abort();
  }, [key, path]);
  if (result.data && auth.current !== getAuthToken())
    return { key, error: "账号已变化，请刷新。" };
  return result.key === key || path === "business" ? result : { key };
}
const ReportDeck = lazy(() => import("./MemoryHubReportDeck"));
const reportHeader = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';img-src data:;font-src data:;form-action 'none';base-uri 'none'"><style>body{overflow:auto!important} @media print{body{display:none}}</style>`;
function Original({
  item,
  close,
}: {
  item: Pick<Customer, "id" | "name">;
  close: () => void;
}) {
  const { data, error } = useBusiness<Report>(
    "business/report/" + encodeURIComponent(item.id),
    0,
  );
  const title = item.id.startsWith("doc_") ? "业务报告原文" : "客户画像原文";
  return (
    <Modal
      width="94vw"
      open
      title={
        item.name +
        (item.id.startsWith("doc_") ? " · 业务报告" : " · 原始画像报告")
      }
      footer={null}
      onCancel={close}
      style={{ top: 22 }}
      className="xl-original"
    >
      {error ? (
        <Alert type="warning" message={error} />
      ) : !data ? (
        <Spin tip="正在核对报告权限">
          <div style={{ height: 200 }} />
        </Spin>
      ) : (
        <>
          <p>
            {data.date}　{data.limited ? "已按业务角色裁剪章节" : "原始 HTML"}
            　·　仅供当前账号查阅
          </p>
          {/<section\b/i.test(data.html) &&
          /\bid\s*=\s*["']stage["']/i.test(data.html) ? (
            <Suspense fallback={<Spin />}>
              <ReportDeck
                key={item.id}
                title={title}
                html={data.html}
                header={reportHeader}
              />
            </Suspense>
          ) : (
            <iframe
              title={title}
              referrerPolicy="no-referrer"
              sandbox=""
              srcDoc={reportHeader + data.html}
              style={{
                width: "100%",
                height: "75vh",
                border: 0,
                background: "white",
              }}
            />
          )}
        </>
      )}
    </Modal>
  );
}
function Directory({
  data,
  initial,
  region,
  follow,
  links,
  product,
}: {
  data: List;
  initial?: string;
  region?: string;
  follow?: (id: string) => void;
  links?: (name: string, id: string) => React.ReactNode;
  product?: (s: string) => void;
}) {
  const [historic, showHistory] = useState<string>();
  const [channel, toggle] = useState(false),
    [dim, select] = useState<Dimension | null>(null),
    [filters, set] = useState<Partial<Record<Dimension, string>>>({
      area: region,
    }),
    [q, query] = useState(""),
    [page, turn] = useState(1),
    [chosen, pick] = useState<Customer | null>(
      data.customers.find((c) => c.id === initial) ?? null,
    ),
    [report, open] = useState(false),
    [area, zone] = useState("");
  function reset(k: Dimension | null = null) {
    query("");
    turn(1);
    pick(null);
    select(k);
    open(false);
  }
  useEffect(() => {
    pick(
      (previous) => data.customers.find((c) => c.id === previous?.id) ?? null,
    );
  }, [data.customers]);
  const list = data.customers.filter((c) =>
    dims.every((k) => !filters[k] || c[k] === filters[k]),
  );
  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const groups = (k: Dimension) => {
    const acc = new Map<string, number>();
    for (const x of list) if (x[k]) acc.set(x[k], (acc.get(x[k]) || 0) + 1);
    return [...acc].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh"),
    );
  };
  const dirs = data.channels.filter(
    (c) => (!area || c.area === area) && match(c.name),
  );
  const rows = dim ? groups(dim).filter(([n]) => match(n)) : [];
  const customers = list.filter((c) =>
    [
      c.name,
      c.area,
      c.owner,
      c.industry,
      ...(c.products || []),
      ...(c.brands || []),
    ].some((x) => x && match(x)),
  );
  const total = channel ? dirs.length : dim ? rows.length : customers.length;
  const paged = <T,>(items: T[]) => items.slice((page - 1) * 8, page * 8);
  const panel = channel ? "渠道" : dim ? labels[dim] : "客户";
  const change = (k: Dimension, v: string) => {
    set({ ...filters, [k]: v });
    reset();
  };
  return (
    <>
      {!data.market && (
        <div className="xe-line xe-nav">
          {["客户关系", "渠道目录"].map((label, i) => (
            <button
              key={label}
              aria-pressed={channel === !!i}
              onClick={() => {
                toggle(!!i);
                reset();
              }}
            >
              {label} ·{" "}
              {count(i ? data.channels.length : data.customers.length)}
            </button>
          ))}
        </div>
      )}
      <div className="xe-line xe-path">
        {channel ? (
          <>
            <Select
              value={area}
              style={{ minWidth: 150 }}
              onChange={(v) => {
                zone(v);
                reset();
              }}
              options={[
                { value: "", label: "全部区域" },
                ...[...new Set(data.channels.map((x) => x.area))]
                  .sort()
                  .map((value) => ({ value, label: value })),
              ]}
            />
            <small>来源 · AI 知识库单渠道分析目录</small>
          </>
        ) : (
          <>
            <b>探索路径</b>
            {dims
              .filter((k) => filters[k])
              .map((k) => (
                <button key={k} onClick={() => change(k, "")}>
                  {filters[k]} ×
                </button>
              ))}
            {dims.some((k) => filters[k]) ? (
              <button
                onClick={() => {
                  set({});
                  reset();
                }}
              >
                清空筛选
              </button>
            ) : (
              <small>选择战区、行业或负责人缩小范围。点击客户查看报告。</small>
            )}
          </>
        )}
      </div>
      <div className={channel ? "xl-channel" : "xe-split"}>
        {!channel && (
          <div className="xe-stage">
            <div className="xe-map">
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {dims.map((k, i) => (
                  <line
                    key={k}
                    x1="50"
                    y1="50"
                    x2={i % 2 ? 82 : 18}
                    y2={i < 2 ? 18 : 82}
                    className={dim === k ? "on" : ""}
                  />
                ))}
              </svg>
              {dims.map((k, i) => {
                const Icon = icons[k],
                  g = groups(k);
                return (
                  <button
                    key={k}
                    data-dim={k}
                    aria-pressed={dim === k}
                    style={{
                      gridColumn: i % 2 ? 3 : 1,
                      gridRow: i < 2 ? 1 : 3,
                    }}
                    onClick={() => reset(k)}
                  >
                    <span className="xe-node">
                      <Icon size={17} />
                      {labels[k]}
                      <strong>
                        {chosen ? Number(Boolean(chosen[k])) : g.length}
                      </strong>
                    </span>
                    <small>
                      {chosen
                        ? chosen[k] || "暂无记录"
                        : g.length
                        ? g[0][0] + " · " + count(g[0][1]) + " 家"
                        : "暂无记录"}
                    </small>
                  </button>
                );
              })}
              <button className="xe-core" onClick={() => reset()}>
                <Network size={20} />
                <strong>{chosen ? "返回" : count(list.length)}</strong>客户列表
              </button>
            </div>
            <div className="xe-legend">
              {chosen
                ? chosen.name
                : "已匹配画像文件 " +
                  count(list.filter((x) => x.date).length) +
                  " 家 · 节点列出覆盖客户最多的条目"}
            </div>
          </div>
        )}
        <div className="xe-panel">
          {chosen ? (
            <>
              <button className="xe-link" onClick={() => pick(null)}>
                <ArrowLeft size={14} />
                返回列表
              </button>
              <h3>{chosen.name}</h3>
              {dims.map((k) => (
                <div key={k} className="xe-field">
                  <small>{labels[k]}</small>
                  {chosen[k] ? (
                    <button onClick={() => change(k, chosen[k])}>
                      {chosen[k]}
                      <ChevronRight size={14} />
                    </button>
                  ) : (
                    "暂无记录"
                  )}
                </div>
              ))}
              {chosen.products?.length ? (
                <div className="xe-line">
                  <small>历史产品线</small>
                  {chosen.products.map((v) => (
                    <button
                      className="xe-link"
                      key={v}
                      disabled={!product}
                      onClick={() => product?.(v)}
                    >
                      {v}
                      {chosen.currentProducts?.includes(v) ? " · 本期" : ""}
                    </button>
                  ))}
                </div>
              ) : null}
              {chosen.brands?.length ? (
                <div>报告提及　{chosen.brands.join("、")}</div>
              ) : null}
              {links?.(chosen.name, chosen.id)}
              {chosen.history && chosen.history.length > 1 && (
                <div className="xe-line">
                  <small>历次画像</small>
                  {chosen.history.map((h) => (
                    <button
                      className="xe-link"
                      key={h.id}
                      onClick={() => showHistory(h.id)}
                    >
                      {h.date}
                    </button>
                  ))}
                </div>
              )}
              {historic && (
                <Original
                  item={{ name: chosen.name, id: historic }}
                  close={() => showHistory(undefined)}
                />
              )}
              <small>最近匹配的报告日期　{chosen.date || "暂无唯一文件"}</small>
              <Button
                type="primary"
                disabled={!chosen.date}
                onClick={() => open(true)}
                icon={<FileText size={16} />}
              >
                查看原始画像报告
              </Button>
              {follow &&
                data.market?.batch?.allocations.some(
                  (a) => a.candidate === chosen.id,
                ) && (
                  <button className="xe-link" onClick={() => follow(chosen.id)}>
                    核对同战区同名分配记录 <ChevronRight size={14} />
                  </button>
                )}
              <small>
                打开前会重新核对管理员身份、客户主档和原始文件。未匹配到唯一文件的客户暂不提供原文。
              </small>
              {report && <Original item={chosen} close={() => open(false)} />}
            </>
          ) : (
            <>
              <div className="xe-line">
                <b>
                  {panel} · {count(total)}
                </b>
                <small>
                  {channel ? "区域 / 文件" : dim ? "客户数" : "负责人"}
                </small>
              </div>
              <Input
                allowClear
                value={q}
                onChange={(e) => {
                  query(e.target.value);
                  turn(1);
                }}
                placeholder={
                  channel
                    ? "搜索渠道名称"
                    : dim
                    ? "搜索" + labels[dim]
                    : "搜索客户名称、负责人、战区或行业"
                }
                prefix={<Search size={14} />}
              />
              <div className="xe-ranking">
                {channel
                  ? paged(dirs).map((c) => (
                      <div className="xl-directory" key={c.name + c.area}>
                        <b>{c.name}</b>
                        <small>
                          {c.area} · {c.count} 份
                        </small>
                      </div>
                    ))
                  : dim
                  ? paged(rows).map(([name, n]) => (
                      <button key={name} onClick={() => change(dim, name)}>
                        <span>{name}</span>
                        <i style={{ width: (100 * n) / list.length + "%" }} />
                        <b>{n}</b>
                        <ChevronRight size={14} />
                      </button>
                    ))
                  : paged(customers).map((c) => (
                      <button key={c.id} onClick={() => pick(c)}>
                        <span>{c.name}</span>
                        <small>{c.owner || "—"}</small>
                        <ChevronRight size={14} />
                      </button>
                    ))}
                {!total && (
                  <small>
                    {q ? "没有匹配的条目。" : "当前范围内暂无可见记录。"}
                  </small>
                )}
              </div>
              {total > 8 && (
                <Pagination
                  simple
                  size="small"
                  current={page}
                  total={total}
                  pageSize={8}
                  onChange={turn}
                  showSizeChanger={false}
                />
              )}
            </>
          )}
        </div>
      </div>
      <p className="xe-note">
        仅管理员可见。报告取自 AI 知识库普通业务目录，敏感目录和回收站已排除。
      </p>
    </>
  );
}
export default function MemoryHubLive() {
  const { token } = theme.useToken();
  const [rev, refresh] = useState(0);
  const { data, error } = useBusiness<List>("business", rev);
  useEffect(() => {
    const clear = () => {
      if (document.visibilityState === "visible") refresh((v) => v + 1);
    };
    const timer = setInterval(() => refresh((v) => v + 1), 300000);
    document.addEventListener("visibilitychange", clear);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", clear);
    };
  }, []);
  return (
    <div
      className="xe xl-live"
      style={
        {
          "--line": token.colorBorderSecondary,
          "--ink": token.colorText,
          "--muted": token.colorTextSecondary,
          "--panel": token.colorBgContainer,
          "--blue": token.colorInfoText,
          "--soft": "rgba(66,123,229,0.10)",
          "--fill": token.colorFillQuaternary,
        } as CSSProperties
      }
    >
      <div className="xe-line xe-head">
        <h3>销售经营图谱</h3>
        <span>仅管理员</span>
        <small>AI 知识库</small>
        <Button
          size="small"
          onClick={() => refresh(rev + 1)}
          icon={<RefreshCw size={14} />}
        >
          刷新
        </Button>
      </div>
      {error ? (
        <Alert showIcon style={{ marginTop: 20 }} type="info" message={error} />
      ) : data ? (
        data.market ? (
          <MarketView
            key={JSON.stringify(data.market.batch?.period)}
            market={data.market}
            clients={data.customers}
            channels={data.channels}
            renderClient={(loc, go, links) => (
              <Directory
                data={data}
                links={links}
                product={
                  data.market?.batch?.profiles
                    ? (product) => go({ tab: 9, product })
                    : undefined
                }
                initial={loc.id}
                region={loc.area}
                follow={(id) =>
                  go({
                    tab: 3,
                    row: data.market?.batch?.allocations.find(
                      (a) => a.candidate === id,
                    ),
                  })
                }
              />
            )}
            renderReport={(doc, close) => <Original item={doc} close={close} />}
          />
        ) : (
          <Directory data={data} />
        )
      ) : (
        <Spin tip="正在核验管理员身份">
          <div style={{ height: 240 }} />
        </Spin>
      )}
    </div>
  );
}
