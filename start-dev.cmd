@echo off
chcp 65001 >nul
title 云游焦作 1.0 开发服务器
cd /d E:\doubaowork\yunyou-jiaozuo-1.0
call npm.cmd run dev
pause
