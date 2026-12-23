# Octop 企业知识图谱

这是独立的管理员主题和只读采集模块，基于 Octop v1.0.3b14 的 Dashboard。提供经营全景、客户与渠道关系、分配核查、按产品筛选线索和报告预览。图中的虚线表示同名候选。交货汇总不能证明分配后成交或实际报备归属。

## 幻灯片报告

支持带有 `#stage > section.slide` 结构的 1280 × 720 报告。通过目录和翻页按钮浏览，可切换为原始尺寸。预览保留 iframe 沙箱，禁用报告内置脚本和外部资源。图表仅从可识别的 Chart.js 字面量中提取数据，由 ECharts 重绘。原始脚本的自定义格式和事件不会执行，动态计算的数据可能无法预览。

## 本地验证

在仓库根目录用 PowerShell 7 执行以下命令。需要 Node.js、Python 3.10+ 和 Chrome。示例数据仅用于浏览器测试。

```powershell
npm ci --prefix dashboard
Set-Location extensions/xiaolei/memory-hub
python -m pip install boto3 openpyxl lxml playwright
python -B -m unittest test_period test_relations
./build-theme.ps1
# 将第一行输出的构建目录填入参数
python -B test_live_ui.py "<构建目录>" --chrome --restore
```

## 接入

主题入口为 `/knowledge-bases?tab=business`。部署方需提供同源的管理员接口 `GET /xl-memory/v1/business` 和 `GET /xl-memory/v1/business/report/{id}`。前端沿用 Octop 登录态。服务端必须验证当前账号的管理员权限，按授权范围筛选文件，对每次原文请求重新校验对象及版本。不要公开存储桶或将访问凭据传到浏览器。

`portal/demo.cjs` 和 `portal/sample.cjs` 展示接口字段。报告返回 JSON，包含 date、limited、html。实际客户主档、鉴权、代理及部署配置由接入方提供。

`portal/market.py` 从 S3 兼容对象存储读取约定结构的报表，使用 GRAPH_S3_ENDPOINT、GRAPH_BUCKET 及 boto3 的默认凭据来源。先用 `python portal/market.py --counts` 验证汇总，避免直接打印原始数据。Node 通过 `portal/market.cjs` 调用读取器，可用 GRAPH_PYTHON 指定解释器。新分配批次需配对 Excel 和 CSV、分配前三个快照、一个分配后快照以及同截止日的交货汇总。
