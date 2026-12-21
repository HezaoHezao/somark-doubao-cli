# somark-doubao-cli

SoMark 文档解析的命令行工具（安装后的命令名为 `somark-doubao`），供豆包工作插件「SoMark 文档解析」使用。它把 PDF、图片、Word 和 PowerPoint 解析成 Markdown 或结构化 JSON。

- **登录**：在浏览器里登录 SoMark 账号并授权，不使用 API Key。
- **三种使用方式**：官网、免费、私有化部署，都需要先登录。
- **凭据安全**：登录凭据只保存在系统凭据库（Windows 凭据管理器或 macOS 钥匙串）。

## 安装

在豆包工作里使用插件时会自动安装。手动安装需要 Node.js 18 或更高版本：

```bash
npm install -g somark-doubao-cli
```

## 快速开始

```bash
somark-doubao login                 # 浏览器登录
somark-doubao parse document.pdf    # 解析，Markdown 输出到屏幕
```

## 登录

```bash
somark-doubao login                 # 国内站 somark.cn（默认）
somark-doubao login --region ai     # 国际站 somark.ai
```

命令会打开浏览器并显示验证码。核对网页上的验证码一致后确认授权，命令随后显示账号、项目和当前档位。

- 已经登录时不会重复登录。要换项目，运行 `somark-doubao login --force`。
- 智能体在对话中调用时，可以分两步完成：`somark-doubao login --no-wait` 输出链接和验证码后立即返回，`somark-doubao auth wait --timeout 5m` 等待用户确认。

```bash
somark-doubao status          # 查看登录状态
somark-doubao status --json   # 单行 JSON，不联网，退出码恒为 0
somark-doubao logout          # 撤销授权并删除本机登录记录，保留档位设置
```

## 三个档位

| 档位 | 命令 | 请求发往 | 携带登录凭据 | 限制 |
| --- | --- | --- | --- | --- |
| 官网档 | `somark-doubao use api` | SoMark 官网 | 是 | 按账户余额 |
| 免费档 | `somark-doubao use oxr` | `free-oxr.somark.cn`（国际站为 `.ai`） | 否 | 单个文件不超过 10 MB、20 页；支持 PDF、PNG、JPG、JPEG、BMP、TIF、TIFF、WEBP |
| 私有化档 | `somark-doubao use private --url <地址>` | 你配置的私有部署 | 否 | 由私有部署决定 |

- 切换档位不会退出登录。运行 `somark-doubao use` 查看当前档位。
- 只在用户明确要求时切换。文件超出免费档限制时会报错说明原因，不会自动换档。
- 登录凭据只发往 SoMark 官网。

### 私有化部署

```bash
somark-doubao use private --url https://ocr.example.com/api/v1
```

文件会发送到你配置的地址，地址是否正确、数据是否安全由你负责。非本机的 `http` 地址会提示明文传输。私有部署需要兼容 SoMark `/api/v1` 接口，访问控制请在内网、VPN 或网关上实现。

## 解析

```bash
somark-doubao parse document.pdf --formats md,json --out parsed/
somark-doubao parse a.pdf b.pdf --out parsed/            # 批量
somark-doubao parse --file-list files.txt --out parsed/  # 文件清单，每行一个路径
somark-doubao parse large.pdf --async                    # 提交任务，返回任务号
somark-doubao parse --task-id <任务号> --wait             # 等待并取回结果
```

| 常用选项 | 作用 |
| --- | --- |
| `--formats md,json,zip` | 输出格式 |
| `--out <路径>` | 保存位置 |
| `--image-fmt url\|base64\|file\|none` | 图片返回方式 |
| `--formula-fmt latex\|mathml\|ascii` | 公式格式 |
| `--table-fmt markdown\|html\|image` | 表格格式 |
| `--title-levels` | 识别标题层级 |
| `--cross-page-text` / `--cross-page-table` | 跨页合并文本 / 表格 |
| `--keep-header-footer` | 保留页眉页脚 |

完整选项见 `somark-doubao parse --help`。解析结果输出到 stdout，当前档位和主机输出到 stderr。

## 用量与诊断

```bash
somark-doubao usage
somark-doubao usage --format json
somark-doubao usage --project-id <项目号> --start-date 2026-11-11 --end-date 2026-12-10
somark-doubao doctor    # 检查运行环境、凭据库、登录状态和网络连通
```

## 退出码

| 退出码 | 含义 |
| --- | --- |
| 0 | 成功 |
| 1 | 文件不符合要求或解析失败 |
| 2 | 需要登录，或网络、授权服务异常 |
| 3 | 用法错误 |

## 本机数据

| 内容 | 位置 |
| --- | --- |
| 登录凭据 | 系统凭据库，服务名 `somark-doubao` |
| 档位、私有地址、设备名和编号 | `~/.somark-doubao/config.json`（不含密钥） |

## 许可与链接

Apache-2.0 · [somark.cn](https://somark.cn) · [隐私政策](https://docs.somark.cn/privacy-policy)
