import { useState } from "react";
import { Modal, Input, Pagination } from "antd";
import { Network } from "lucide-react";
import type { Props, Go, Row, Location } from "./MemoryHubMarket";
import "./MemoryHubLinks.less";

type Node = {
  kind: string;
  name: string;
  id?: string;
  row?: Row;
  to?: Location;
};
type Edge = { to: Node; label: string; source: string; candidate: boolean };
type Options = {
  data: Props;
  id?: string;
  row?: Row;
  channel?: string;
  go: Go;
};
const norm = (s: string) =>
  s.replace(/\s+/g, "").replace(/（/g, "(").replace(/）/g, ")").toLowerCase();
function neighbors(data: Props, node: Node) {
  const result: Edge[] = [];
  const batch = data.market.batch!;
  const { kind, name, id } = node;
  const customer = (c: Props["clients"][number]): Node => ({
    kind: "客户",
    name: c.name,
    id: c.id,
    to: { tab: 1, id: c.id },
  });
  const dealer = (name: string): Node => ({
    kind: "渠道",
    name,
    to: { tab: 2, channel: name },
  });
  const product = (name: string): Node => ({
    kind: "产品",
    name,
    to: { tab: 9, product: name },
  });
  const assigned = (r: Row): Node => ({
    kind: "分配客户",
    name: r.name,
    row: r,
    to: { tab: 3, row: r },
  });
  const add = (to: Node, label: string, source: string, candidate = false) =>
    result.push({ to, label, source, candidate });
  const profile = (c: Props["clients"][number]) =>
    c.area + " · 客户主档 · " + (c.date || "暂无画像日期");
  const line = (r: Row) =>
    r.office +
    " · 分配名单 · 第 " +
    (r.references[0]?.[0]?.split("/")[1] || "—") +
    " 行";
  const windowSource = (r: Row) =>
    (batch.period?.window || "交货统计") +
    " · " +
    (r.windowAmount == null
      ? "金额待核实"
      : r.windowAmount.toLocaleString("zh-CN") + " 元") +
    " · " +
    r.windowRef;
  if (kind === "客户" || kind === "分配客户") {
    const c = data.clients.find((x) => x.id === (id || node.row?.candidate));
    const r =
      node.row ||
      (id ? batch.allocations.find((x) => x.candidate === id) : undefined);
    if (r) {
      if (!node.row) add(assigned(r), "同名分配", line(r), true);
      add(dealer(r.channel), "分配渠道", line(r), !node.row);
      if (r.seen) add(dealer(r.seen), "交货渠道", windowSource(r), true);
    }
    if (c) {
      if (node.row) add(customer(c), "同名主档", profile(c), true);
      if (c.owner)
        add({ kind: "负责人", name: c.owner }, "负责", profile(c), !!node.row);
      if (c.date)
        add(
          { kind: "画像", name: c.date, to: { tab: 1, id: c.id } },
          "画像报告",
          profile(c),
          !!node.row,
        );
      for (const p of c.products || [])
        add(product(p), "画像产品", profile(c), !!node.row);
    }
    const area = c?.area || r?.area;
    for (const p of batch.projects || [])
      if (p.area === area && norm(p.customer) === norm(name))
        add(
          { kind: "项目", name: p.name, to: { tab: 6, area, keyword: name } },
          "同名项目",
          p.stage + " · " + p.ref,
          true,
        );
    for (const p of batch.profiles || []) {
      const hit = [...p.ranking, ...p.minutes].find(
        (f) => norm(f.name) === norm(name),
      );
      if (hit)
        add(
          dealer(p.channel),
          "报告同名",
          p.area + " · " + p.date + " · " + hit.ref,
          true,
        );
    }
  } else if (kind === "渠道") {
    const p = batch.profiles?.find((x) => x.channel === name);
    for (const f of p?.products || [])
      if (f.value > 0)
        add(product(f.name), "产品记录", p?.date + " · 渠道分析 · " + f.ref);
    for (const r of batch.allocations) {
      if (r.channel === name) add(assigned(r), "分配客户", line(r));
      if (r.seen === name) add(assigned(r), "交货同名", windowSource(r), true);
    }
  } else if (kind === "负责人") {
    for (const c of data.clients)
      if (c.owner === name) add(customer(c), "负责客户", profile(c), true);
  } else if (kind === "产品") {
    for (const c of data.clients)
      if (c.products?.includes(name)) add(customer(c), "画像提及", profile(c));
    for (const p of batch.profiles || []) {
      const f = p.products.find((v) => v.name === name && v.value > 0);
      if (f) add(dealer(p.channel), "渠道记录", p.date + " · " + f.ref);
    }
  }
  return result;
}
export function RelationMap({ data, id, row, channel, go }: Options) {
  const [path, set] = useState<Node[]>([]);
  const [page, turn] = useState(1),
    [q, search] = useState(""),
    [at, pick] = useState(0);
  const c = data.clients.find((x) => x.id === id);
  const root: Node = channel
    ? { kind: "渠道", name: channel }
    : row
    ? { kind: "分配客户", name: row.name, row }
    : { kind: "客户", name: c?.name || "", id };
  function show(nodes: Node[]) {
    set(nodes);
    turn(1);
    search("");
    pick(0);
  }
  if (!root.name || !data.market.batch) return null;
  const node = path[path.length - 1];
  const edges = node
    ? neighbors(data, node).filter((e) =>
        norm(e.label + e.to.name + e.to.kind).includes(norm(q)),
      )
    : [];
  const list = edges.slice((page - 1) * 6, page * 6);
  const active = list[at] || list[0];
  function visit(to: Location) {
    show([]);
    go(to);
  }
  return (
    <>
      <button className="xe-link" onClick={() => show([root])}>
        <Network size={15} /> 展开关系图 →
      </button>
      <Modal
        width={840}
        title="业务关系图"
        footer={null}
        open={!!node}
        onCancel={() => show([])}
      >
        {node && (
          <div className="xf-map">
            <div className="xf-top">
              <div>
                {path.map((n, i) => (
                  <button key={i} onClick={() => show(path.slice(0, i + 1))}>
                    {i ? " › " : ""}
                    {n.kind} · {n.name}
                  </button>
                ))}
              </div>
              <Input
                allowClear
                value={q}
                placeholder="查找关系或节点"
                onChange={(e) => {
                  search(e.target.value);
                  turn(1);
                  pick(0);
                }}
              />
            </div>
            <div className="xf-key">
              实线为来源直接记录　┄ 虚线为同名候选，需核对身份
            </div>
            <div className="xf-tree">
              <div className="xf-root">
                <span>{node.kind}</span>
                <strong>{node.name}</strong>
                <small>{edges.length} 条关联</small>
              </div>
              <div>
                {list.map((e, i) => (
                  <div className="xf-branch" key={i}>
                    <button
                      className="xf-edge"
                      data-match={e.candidate}
                      aria-pressed={e === active}
                      onClick={() => pick(i)}
                    >
                      <span>{e.label}</span>
                    </button>
                    <button
                      className="xf-leaf"
                      aria-pressed={e === active}
                      onClick={() =>
                        e.to.kind === "画像" || e.to.kind === "项目"
                          ? e.to.to && visit(e.to.to)
                          : show([...path.slice(-5), e.to])
                      }
                    >
                      <small>{e.to.kind} ↗</small>
                      {e.to.name}
                    </button>
                  </div>
                ))}
                {!list.length && <p>当前范围无相关记录</p>}
              </div>
            </div>
            {edges.length > 6 && (
              <Pagination
                simple
                current={page}
                total={edges.length}
                pageSize={6}
                showSizeChanger={false}
                onChange={(p) => {
                  turn(p);
                  pick(0);
                }}
              />
            )}
            {active && (
              <div className="xf-origin">
                <b>
                  {active.label} · {active.to.name}
                </b>
                <span>{active.source}</span>
                {active.to.to && (
                  <button onClick={() => visit(active.to.to!)}>
                    查看
                    {active.to.kind === "画像"
                      ? "客户画像与原文"
                      : active.to.kind + "详情"}{" "}
                    →
                  </button>
                )}
              </div>
            )}
            <div className="xf-key">
              点击连线查看依据，点击节点展开关系。负责人按姓名汇总，产品记录仅供筛选。
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
