# 从零上传到 GitHub

[返回首页](../README.md)

## 1 · 创建空仓库

登录 GitHub，打开 [New repository](https://github.com/new)，仓库名可填 `cumt-nanhu-campus-tour`。可以先选 **Private**，等检查过要公开的内容再调整可见性。在创建页面保持 README、.gitignore 和 license 的初始化选项为空，因为本地已经有项目文件。[GitHub 本地源码上传文档](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github)

## 2 · 在本地做第一次提交

解压仓库包。打开包含 `README.md` 的内层目录，在那里打开 PowerShell。已经安装 Git 时，从初始化开始即可。

```powershell
git --version
git init -b main
git config user.name "你的署名"
git config user.email "你的 GitHub 提交邮箱"
git add .
git diff --cached --stat
git status --short
git commit -m "Archive the Nanhu campus tour and its creation process"
```

如果希望隐藏个人邮件地址，可用 GitHub 邮箱设置中显示的 `noreply` 地址。提交前扫一遍暂存清单，源码和 Markdown 应在其中。视频、本地地图和依赖目录由 `.gitignore` 排除。[GitHub 提交邮箱文档](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address)

## 3 · 推送

把下面 URL 中的 `YOUR-USERNAME` 换成你的 GitHub 用户名，或直接从空仓库页面复制 HTTPS 地址。Git 如弹出网页登录窗口，按提示登录即可。

```powershell
git remote add origin https://github.com/YOUR-USERNAME/cumt-nanhu-campus-tour.git
git push -u origin main
git tag -a v9-roof-fix -m "v9 digital master with the Taoyuan roof repaired"
git push origin v9-roof-fix
```

推送完刷新仓库首页。确认 README 中的「创作过程」「逐轮需求与提示词」「剪辑说明」都能打开。

## 4 · 发布视频

仓库右侧打开 **Releases** → **Draft a new release**。选择刚推送的 `v9-roof-fix`，标题可以填写「v9 · 桃苑餐厅屋顶修复」。

- 附上 `矿大南湖校区导览_50s_v9_屋顶修复.mp4`。它是数字导览母版，约 164 MiB，超过普通 Git 的 100 MiB 单文件限制。
- 要给别人继续剪辑，可附上已确认可以分享的十段剪辑素材压缩包。要展示接入实拍的作品，可另附实际成片，并在说明中标明两个视频的用途。
- 要保留旧版完整视频，可再建一个 `process-archive` Release，按[历史成片索引](figures/README.md#历史成片索引)附上旧视频。
- 点击 **Publish release** 后，在 Releases 页面点开一个附件，确认文件可访问。

[GitHub 发布 Release 的步骤](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository) · [GitHub 大文件限制](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)
