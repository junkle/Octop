# Octop 发布工具

在仓库根目录运行。工具按主程序、可选的图谱主题、读取程序分别比较版本。默认只在本地准备包。上传、安装、确认分开进行，便于在正式切换前检查活跃任务和回退环境。

## 首次配置

- 使用 Python 3.12、Git、uv、Node.js 和 OpenSSH。按项目锁文件准备 Python 环境及 dashboard/node_modules。回归命令使用当前环境，不会自动同步依赖。
- 在 deploy/99 下复制 production.example.json 为 production.json，填写实际部署的主程序提交、上游基线、安装包 SHA-256 和回退目录。对应的 Git 对象需在本地可用。仓库尚未部署时，先建立可信的初始基线。
- 上传时复制 deploy.local.example.json 为 deploy.local.json。206 和 99 分别是测试、正式目标的代号。填写 SSH 别名、主机、用户和服务地址，别名与 SSH 配置须一致。凭据由 SSH 管理，配置文件不存密码。生产探测要求 HTTPS，登录检查适用于开启企微登录的实例。
- 只有安装独立图谱扩展后才需要 graph-production.json。按同目录示例分别记录主题、Dashboard 和读取服务的部署提交。此分支只提供工具，不包含业务数据、私有扩展或真实上线记录。所有本地配置和构建产物均已忽略，请另行安全备份。
- 当前公开分支使用 b9 布局，工具为该版本选择对应的回归清单、包标记和首页入口。升级前核对这些项目及独立主题的兼容性。

## 选择发布范围

```powershell
$Deploy = "deploy/99/deploy.py"
python $Deploy scope
python $Deploy plan
python $Deploy prepare
```

scope 包含未提交改动，plan 比较已提交的历史。先审查范围和其他工作树是否有在途发布，再准备干净的提交。prepare 按范围运行回归和构建，主程序只构建一次。合并上游时附加 --upstream 和已经核对的标签或完整提交。没有运行文件变化时无需构建。单独测试可运行 python deploy/99/deploy.py regress，前后端并行执行。

仅图谱变化时保留原应用环境。可选的 theme-check 命令要求扩展构建脚本、PowerShell 7、Chrome 和 Playwright。输入相同则校验缓存包并重新执行浏览器测试。强制重建加 --fresh。主题与读取服务需独立验收，正式启用后只更新实际切换部分的基线。

## 主程序投放

```powershell
python $Deploy stage 206 $Id --ssh-config $SshConfig --stream
# 运维人员核对实际安装包、依赖、备份、任务、数据库和服务状态，完成测试环境切换及业务测试后再确认
python $Deploy confirm 206 $Id --verified-sha $TestSha --checks-passed
python $Deploy stage 99 $Id --ssh-config $SshConfig --stream
# 核对相同包，完成正式环境切换及验收后再确认
python $Deploy confirm 99 $Id --verified-sha $ProdSha --checks-passed --rollback $Rollback
```

Id 使用 prepare 输出的发布 ID。两个摘要均从目标机实测。Rollback 填写已验证的旧环境目录。--stream 通过一次 SSH 连接传输并核验 SHA-256，完成后才改名。SSH 客户端不兼容时可使用普通 SCP 模式。失败后保留原批次，核对远端状态，避免覆盖已存在的文件。

业务改动、权限、数据库、上游合并等先在测试环境验收，测试时隔离生产消息和任务。正式机沿用同一个包。confirm 核对健康、数据库、企微登录、匿名访问限制和内置首页。独立主题应在主程序入口核验后启用并另行验收。确认失败时先排查原因，必要时恢复备份并核对实际运行版本。

本地运行工具测试可用 python -m pytest -q deploy/99/test_deploy.py，无需真实服务器。
