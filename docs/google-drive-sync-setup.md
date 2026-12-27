# Google Drive 手动云同步配置指南

Tour Guide 采用**纯前端直连 Google Drive + 全手动触发 + 单行程标准 ZIP 归档**方案，无需搭建后端服务器，也不会在应用启动或离线时加载任何 Google 脚本。

为保护你的隐私，公开仓库和默认构建产物中**不包含任何个人 OAuth Client ID**。本指南说明如何免费创建你自己的 Google OAuth 2.0 Web Client ID（约 5 分钟，无需绑卡、无需提交 Google 官方审核）。

---

## 安全与权限说明

- **最小权限范围（`drive.file`）**：Tour Guide 只能读写**自己创建的 `Tour Guide Backups/` 文件夹和其中的 `.zip` 备份**，完全无法访问你网盘里的其他任何私人文件。
- **Testing 模式足够长期自用**：OAuth 同意屏幕保持 `Testing`（测试模式），只需把你自己的 Google 账号加入 `Test users`。未在名单内的其他人**无法登录、也无法访问你的 Drive**。前端 GIS 临时 Token 模式每次按需签发约 1 小时的内存 Access Token，不受 Testing 模式 7 天 Refresh Token 过期限制。
- **安全删除策略**：本机删除行程**不会**删除云端 ZIP 备份。如需清理云端备份，可直接在 Google Drive 网页的 `Tour Guide Backups/` 目录中删除（Google Drive 回收站保留 30 天）。
- **历史版本兜底**：更新已有行程时采用原地 `PATCH` 上传同一个 Drive 文件，Google Drive 会自动为你保留 30 天内的历史版本。

---

## 一次性创建 OAuth Web Client ID（5 步）

### 第 1 步：创建项目并启用 Google Drive API
1. 打开 [Google Cloud Console](https://console.cloud.google.com/)。
2. 新建一个项目（例如命名为 `tour-guide-sync`）。
3. 进入 **APIs & Services → Library**，搜索 **Google Drive API** 并点击 **Enable**。

### 第 2 步：配置 OAuth Consent Screen
1. 进入 **Google Auth Platform → Branding / OAuth consent screen**（老界面在 **APIs & Services → OAuth consent screen**）。
2. User Type 选择 **External**，填写应用名称（如 `Tour Guide Sync`）和你的联系邮箱后保存。
3. 保持发布状态为 **Testing**（无需点击 Publish，无需提交审核）。

### 第 3 步：添加 Test User 与最小权限
1. 在 **Audience / Test users** 中点击 **Add users**，填入你自己的 Google 账号邮箱并保存。
   > 只要保持 Testing 模式且名单里只有你自己，即使他人偶然拿到你的 Client ID 也无法通过授权。
2. 在 **Data Access / Scopes** 中点击 **Add or remove scopes**，仅勾选：
   ```text
   https://www.googleapis.com/auth/drive.file
   ```

### 第 4 步：创建 OAuth 2.0 Web Client ID
1. 进入 **Clients / Credentials → Create Credentials → OAuth client ID**。
2. Application type 选择 **Web application**。
3. 在 **Authorized JavaScript origins** 中添加你要访问应用的站点源（注意不要带末尾斜杠或子路径）：
   - 你的 GitHub Pages 域名，例如：`https://<your-username>.github.io`
   - 本地开发调试域名（可选）：`http://localhost:5173`
4. 点击 **Create**，复制生成的 Client ID（形如 `1234567890-xxxxxxxx.apps.googleusercontent.com`）。

### 第 5 步：将 Client ID 填入 Tour Guide（推荐方式）

#### 方式一（推荐 · 隐私优先）：在网页同步面板中直接粘贴
1. 打开 Tour Guide → 进入 **全部行程 → Google Drive 云同步**（或在任意行程打开「导入导出」弹窗 → 切换到 **Google Drive 云同步** 标签）。
2. 在 **OAuth Client ID 配置** 输入框中粘贴你的 `*.apps.googleusercontent.com`。
3. 点击 **保存 Client ID**。

> 该值**仅保存在你当前浏览器的 `localStorage` 中**，不会提交到代码仓库，也不会随公开站点构建分发。换用新设备时，只需在新浏览器里粘贴一次即可。

#### 方式二（可选）：通过 GitHub Actions 变量注入
如果你自建私有站点，或希望免去多设备重复粘贴，也可以在 GitHub 仓库中设置：
`Settings → Secrets and variables → Actions → Variables → New repository variable`
- Name：`VITE_GOOGLE_CLIENT_ID`
- Value：你的 `*.apps.googleusercontent.com`

重新运行部署工作流后，站点将默认读取该值；未设置时该变量为空字符串。应用内手动保存的本机 Client ID 始终优先于环境变量。

> 说明：OAuth Web Client ID 本身不是密钥（Secret），且配合 Testing 模式与仅自己可见的 Test User 后，他人无法使用它登录或访问你的 Google Drive。不过为了仓库完全洁净，仍推荐使用方式一在浏览器本地粘贴。

---

## 日常使用与双端同步

1. **首次备份**：在电脑端打开 **Google Drive 云同步** → 点击 **连接 Google Drive** → 点击 **一键上传全部本机更新**。
   - 内置罗马示范行程默认标注为「内置示范 · 默认跳过批量备份」，不会混入你的私人批量备份；如需上传，可单独点击其按钮。
2. **查看云端备份**：打开 Google Drive 网页版，可以看到根目录下的 `Tour Guide Backups/` 文件夹。每个行程对应一个标准 ZIP 文件（如 `2025-10-01_行程标题.zip`），解压后即可直接查看 `trip.json`、`AGENT_DIGEST.md`、`photos/` 和 `audio/`。
3. **手机端恢复**：在手机浏览器 / PWA 打开同一站点 → 填入同一 Client ID（如未用方式二）→ 连接同一 Google 账号 → 点击 **一键拉取全部云端新行程**。
4. **冲突保护**：如果电脑和手机都修改了同一个行程，应用不会静默覆盖，而是标记为「双端有差异」并提供三选一：
   - **本机覆盖云端**（旧云端版本会保留在 Drive 30 天历史版本中）
   - **云端覆盖本机**
   - **云端另存为副本**（同时保留两份行程）

---

## 常见问题排查

- **提示「无法加载 Google 登录组件，请检查网络或代理设置」**
  - 应用不会在启动时联网；只有进入云同步标签并在线时才会加载 `https://accounts.google.com/gsi/client`。在国内网络环境下，请先确保当前设备可以正常访问 Google 服务后再重试。
- **手机 Chrome 点击「连接 Google Drive」没有弹出授权窗口**
  - 请先进入「Google Drive 云同步」标签等待 1–2 秒让登录组件预加载完成，再点击按钮；若仍被拦截，请在浏览器站点设置中允许弹窗。
- **提示「Google 登录已过期」**
  - Access Token 仅存于内存且约 1 小时失效。重新点击 **连接 Google Drive** 完成一次授权即可继续操作，已上传完成的行程账本不会丢失。
- **误覆盖了云端某个行程，如何恢复？**
  - 在 Google Drive 网页版找到 `Tour Guide Backups/` 中对应的 `.zip` 文件 → 右键 **文件信息 → 管理版本（Manage versions）** → 下载并恢复 30 天内的任意历史版本。
- **提示 `Error 400: origin_mismatch`**
  - 请回到 Google Cloud Console 检查 **Authorized JavaScript origins**，确保协议（`https://`）、域名完全匹配，且末尾没有 `/` 或 `/tour-guide/` 子路径。
