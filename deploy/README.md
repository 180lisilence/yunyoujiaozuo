# 云游焦作部署记录

## 线上服务

- 地址：http://206.187.214.190:8888/
- 站点目录：/www/wwwroot/yunyou-jiaozuo
- nginx 配置：/www/server/panel/vhost/nginx/yunyou-jiaozuo.conf
- 本仓库归档：deploy/nginx/yunyou-jiaozuo.conf

## 发布

- 代码冻结：v1.0.0，tag 指向 4fde6bac15748eb8d9ccc8974dceb2f54eb033f4
- 构建：npm ci && npm run build
- 发布包：dist.zip，见 GitHub Release v1.0.0

## 可用性监控

- GitHub Actions 每 15 分钟检查 `http://206.187.214.190:8888/` 返回 200 且页面包含“云游焦作”。
- 失败会记录在该仓库的 Actions 运行中，并向仓库所有者发送 GitHub 通知。

## 限制

- 当前仅 IP:8888，无域名/HTTPS。
- 本轮未做手机/模拟器验收；桌面 Chromium + 静态资源检查已通过。
