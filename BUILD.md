# 开发与测试

2.1 使用单独的 connector/package-lock.json 锁定 mcpc。在 Windows x64 上用 npm.cmd ci --prefix connector --ignore-scripts 装入连接组件。运行包另含 connector 目录及其中的依赖与许可。旧版网页内录和下载模式可独立使用。勿打包 data（含授权配置）、日志或 qa。登录时由本机 mcpc 启动浏览器并保管令牌，服务只调用固定的音色和创作工具。

执行 npm.cmd run check、npm.cmd test、npm.cmd run build -- --stage 后，用 node tests/pair-review.mjs、node tests/quick-session.mjs、node tests/pair-capture.mjs、node tests/channel.mjs、node tests/transfer.mjs、node tests/mcpc-loop.mjs 测试。MCP 回环用临时目录，工具和网络响应均由本地测试替身提供。要验证在线授权，在完整安装目录运行本机版本，由用户登录，先搜索音色。生成会扣额度，应由用户点击「生成 A / B」。

2.0 可执行 `npm run build -- --stage` 在 qa/stage 中生成隔离版本。PowerShell 中设置 `$env:GVS_TEST_SERVER='qa/stage/runtime.mjs'` 后，执行 `node tests/author.mjs`、`node tests/web-session.mjs`、`node tests/ui.mjs`。这些测试使用临时资料库。Astra 的 HTTP 调用使用测试替身，验证真实的请求构造、返回解析和本地入库逻辑。单元和服务测试统一执行 `npm test`。正式打包时仍用 `npm run build`。

新增表 character_cards、script_briefs、script_runs 与原 profiles、takes 同库，角色代号即使修改，记录仍按原角色内部 ID 关联。升级前备份 data，勿随发布包分发资料库、录音、日志或密钥。

使用 Node.js 26，执行 npm ci，再执行 npm run build 和 npm run check。npm start 直接运行源码服务器，双击 Start.cmd 使用打包的 runtime.mjs。更新后在原目录用 Stop.cmd 停止旧进程再启动。海岸插画由 node coast.mjs 重绘。

在源码目录执行 node --test tests/backend.test.mjs。用 node tests/ui.mjs 进行单独的浏览器操作测试。需安装 Edge，可以用 EDGE_PATH 指定路径。测试使用临时数据库，云端用测试替身，Windows SAPI 试读要求系统有可用的语音包。GVS_TEST_SERVER=runtime.mjs 可切换到构建后的服务器。监听端口或资料目录可用 GVS_PORT 和 GVS_DATA 覆盖。

1.1 先执行 npm run check、npm run build、npm test。再执行 node tests/capture.mjs、node tests/web-session.mjs 和 node tests/ui.mjs。网页流程测试默认从 runtime.mjs 启动独立资料库，用临时下载目录、隔离的 Edge 页面、模拟剪贴板和合成共享音轨测试 1.0 升级和三种音频入口。联网请求被替换为测试页面。真实共享选择框和平台账号可用性需另行确认。

发布 Windows 运行包时，复制 public、assets、安装好依赖的 connector 目录、src/local.ps1、runtime.mjs、launcher.cjs、Start.cmd、Stop.cmd、README.md 和 THIRD_PARTY.txt。源码仓库仅保留 connector 的两个包清单文件。不要复制 data 或任何本地密钥。
