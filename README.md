# 个人答题网站

基于 Node.js、Express 和 MySQL 的个人答题网站。

## 运行要求

- Node.js
- MySQL

## 配置

复制 `.env.example` 为 `.env`，填写数据库连接信息，并为 `SESSION_SECRET` 设置一段随机字符串。不要把 `.env`、数据库密码或生产环境配置提交到仓库。

启动前安装依赖：

```sh
npm ci
npm start
```

服务器运行需要提供 `DB_USER`、`DB_PASSWORD`、`DB_NAME` 和 `SESSION_SECRET`。`DB_HOST` 默认是 `127.0.0.1`，`PORT` 默认是 `3000`。

用户头像和自定义音效保存在 `public/uploads/`，属于运行时数据，不纳入版本控制。
